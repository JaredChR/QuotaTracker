use core_domain::{AccountId, Alias, ProviderId};
use time::UtcDateTime;
use uuid::Uuid;

use crate::{
    Account, AccountChanges, AccountRepository, ProfileError, ProfileStore, ProviderSessions,
    Secret, SecretRef, SecretStore, SecretStoreError, StoreError,
};

/// Adds, repairs and deletes accounts across the database, the credential store and the profiles.
#[derive(Debug)]
pub struct AccountService<R, S, P, V> {
    /// Account records.
    pub records: R,
    /// Credential store.
    pub secrets: S,
    /// Profile directories.
    pub profiles: P,
    /// Provider sessions.
    pub sessions: V,
}

/// What the user chose for a new account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewAccount {
    /// Provider of the account.
    pub provider_id: ProviderId,
    /// Name, unique inside the provider.
    pub alias: Alias,
    /// Colour token.
    pub color: String,
}

/// An account operation failed.
#[derive(Debug, thiserror::Error)]
pub enum AccountError {
    /// The database refused the change.
    #[error(transparent)]
    Store(#[from] StoreError),
    /// The credential store failed.
    #[error(transparent)]
    Secret(#[from] SecretStoreError),
    /// The profile directory failed.
    #[error(transparent)]
    Profile(#[from] ProfileError),
    /// Another account of this provider already uses the credential.
    #[error("this credential is already in use")]
    CredentialInUse,
    /// The session belongs to another person than before.
    #[error("someone else signed in")]
    OtherIdentity,
    /// The account does not use a credential of this app.
    #[error("this account has no credential")]
    NoCredential,
}

/// Whether deleting an account closes its provider session first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Revocation {
    /// Stop if the session cannot be closed.
    Required,
    /// The user accepted that the session may stay open at the provider.
    Skip,
}

/// One step of an account deletion, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeletionStep {
    /// Prevent new syncs.
    Pause,
    /// Close the provider session.
    Revoke,
    /// Delete the credential.
    Secret,
    /// Delete the profile directory.
    Profile,
    /// Delete the account and its history.
    Records,
}

/// The deletion stopped. The account is still listed, so the user can try again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum DeletionError {
    /// The account does not exist.
    #[error("not found")]
    NotFound,
    /// This step failed; the earlier ones are done and safe to repeat.
    #[error("deletion stopped at {0:?}")]
    StoppedAt(DeletionStep),
}

/// What a finished deletion removed, to show it to the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeletionReport {
    /// The provider session was closed.
    pub session_revoked: bool,
    /// A credential was deleted from the operating system store.
    pub credential_deleted: bool,
}

impl<R, S, P, V> AccountService<R, S, P, V>
where
    R: AccountRepository,
    S: SecretStore,
    P: ProfileStore,
    V: ProviderSessions,
{
    /// Adds an account that signs in with a credential.
    ///
    /// The record is written before the credential: if the app stops in between, the user sees an account
    /// without credential instead of leaving a hidden credential behind.
    ///
    /// # Errors
    /// Fails when the alias or the credential is already in use, or when a store fails. Nothing is left
    /// behind unless the database also refuses to undo the record, which then stays visible.
    pub async fn add_with_secret(
        &self,
        new: NewAccount,
        secret: &Secret,
        now: UtcDateTime,
    ) -> Result<Account, AccountError> {
        self.require_unused(&new.provider_id, secret, None).await?;
        let reference = SecretRef::random();
        let account = build(new, Some(reference), now);
        self.records.add_account(&account).await?;
        if let Err(error) = self.secrets.write(reference, secret) {
            self.undo(&account).await;
            return Err(error.into());
        }
        Ok(account)
    }

    /// Adds an account whose session is kept by an official CLI in its own profile directory. It starts
    /// paused, because nobody signed in yet; see [`Self::finish_sign_in`].
    ///
    /// # Errors
    /// Fails when the alias is already in use or the directory cannot be created.
    pub async fn add_with_profile(
        &self,
        new: NewAccount,
        now: UtcDateTime,
    ) -> Result<Account, AccountError> {
        let account = Account {
            paused: true,
            ..build(new, None, now)
        };
        self.records.add_account(&account).await?;
        if let Err(error) = self.profiles.create(account.id) {
            self.undo(&account).await;
            return Err(error.into());
        }
        Ok(account)
    }

    /// Records who signed in to an account with a profile. The first time, the account starts to sync.
    ///
    /// # Errors
    /// Fails when someone else signed in, or when another account already belongs to the same person. The
    /// caller must then close the session.
    pub async fn finish_sign_in(&self, id: AccountId, identity: &str) -> Result<(), AccountError> {
        let account = self.find(id).await?;
        if account
            .identity_hash
            .as_ref()
            .is_some_and(|before| before != identity)
        {
            return Err(AccountError::OtherIdentity);
        }
        self.records.set_identity(id, identity).await?;
        if account.identity_hash.is_none() {
            self.set_paused(&account, false).await?;
        }
        Ok(())
    }

    /// Pauses an account while someone signs in to it again, so that nobody else's numbers are read. Returns
    /// it as it was, for [`Self::settle_sign_in`].
    ///
    /// # Errors
    /// Fails when the account does not exist or the database refuses the change.
    pub async fn begin_sign_in_again(&self, id: AccountId) -> Result<Account, AccountError> {
        let account = self.find(id).await?;
        self.set_paused(&account, true).await?;
        Ok(account)
    }

    /// Ends what [`Self::begin_sign_in_again`] started, whether it worked or not. `current` is who the session
    /// belongs to now, or `None` if that is not known. A session that is not surely of the owner is closed. If
    /// it cannot be closed, the account stays paused.
    ///
    /// # Errors
    /// Fails when the account does not exist or the database refuses the change.
    pub async fn settle_sign_in(
        &self,
        before: &Account,
        current: Option<&str>,
    ) -> Result<(), AccountError> {
        let is_owner = current.is_some() && current == before.identity_hash.as_deref();
        if !is_owner && self.sessions.revoke(before).await.is_err() {
            return Ok(());
        }
        // Read again: the user may have changed the name meanwhile.
        let account = self.find(before.id).await?;
        self.set_paused(&account, before.paused).await
    }

    async fn set_paused(&self, account: &Account, paused: bool) -> Result<(), AccountError> {
        let changes = AccountChanges {
            alias: account.alias.clone(),
            color: account.color.clone(),
            paused,
        };
        Ok(self.records.update_account(account.id, &changes).await?)
    }

    /// Adds an account whose values the user types. It has no credential and no session.
    ///
    /// # Errors
    /// Fails when the alias is already in use or the database refuses the record.
    pub async fn add_manual(
        &self,
        new: NewAccount,
        now: UtcDateTime,
    ) -> Result<Account, AccountError> {
        let account = build(new, None, now);
        self.records.add_account(&account).await?;
        Ok(account)
    }

    /// Deletes stored credentials that belong to no account (risk R9). Returns how many.
    ///
    /// The credentials are listed before the accounts, and an account is always recorded before its
    /// credential, so an account that is being added is never mistaken for a missing one.
    ///
    /// # Errors
    /// Fails when a store fails. Without a full list of accounts nothing is deleted.
    pub async fn remove_orphan_secrets(&self) -> Result<usize, AccountError> {
        let stored = self.secrets.list()?;
        let accounts = self.records.list_accounts().await?;
        let mut removed = 0;
        for reference in stored {
            if accounts.iter().all(|a| a.secret_ref != Some(reference)) {
                self.secrets.delete(reference)?;
                removed += 1;
            }
        }
        Ok(removed)
    }

    /// Replaces the credential of an account, for example after it expired.
    ///
    /// # Errors
    /// Fails when the account has no credential, another account uses the new one, or a store fails.
    pub async fn replace_secret(&self, id: AccountId, secret: &Secret) -> Result<(), AccountError> {
        let account = self.find(id).await?;
        let reference = account.secret_ref.ok_or(AccountError::NoCredential)?;
        self.require_unused(&account.provider_id, secret, Some(id))
            .await?;
        Ok(self.secrets.write(reference, secret)?)
    }

    /// Deletes an account and everything the app keeps about it. The record goes last, and each step can
    /// be repeated, so a deletion that stopped can be tried again.
    ///
    /// # Errors
    /// Fails with the step that could not be completed.
    pub async fn delete(
        &self,
        id: AccountId,
        revocation: Revocation,
    ) -> Result<DeletionReport, DeletionError> {
        let stop = |step| DeletionError::StoppedAt(step);
        let account = self.find(id).await.map_err(|error| match error {
            StoreError::NotFound => DeletionError::NotFound,
            _ => stop(DeletionStep::Pause),
        })?;
        let paused = AccountChanges {
            alias: account.alias.clone(),
            color: account.color.clone(),
            paused: true,
        };
        self.records
            .update_account(id, &paused)
            .await
            .map_err(|_| stop(DeletionStep::Pause))?;
        let session_revoked = self.sessions.revoke(&account).await.is_ok();
        if !session_revoked && revocation == Revocation::Required {
            return Err(stop(DeletionStep::Revoke));
        }
        if let Some(reference) = account.secret_ref {
            self.secrets
                .delete(reference)
                .map_err(|_| stop(DeletionStep::Secret))?;
        }
        self.profiles
            .remove(id)
            .map_err(|_| stop(DeletionStep::Profile))?;
        self.records
            .delete_account(id)
            .await
            .map_err(|_| stop(DeletionStep::Records))?;
        Ok(DeletionReport {
            session_revoked,
            credential_deleted: account.secret_ref.is_some(),
        })
    }

    async fn find(&self, id: AccountId) -> Result<Account, StoreError> {
        self.records
            .get_account(id)
            .await?
            .ok_or(StoreError::NotFound)
    }

    /// The same credential twice would count one limit as two accounts. Credentials are compared in
    /// memory because not even a hash of them is written to the database.
    async fn require_unused(
        &self,
        provider: &ProviderId,
        secret: &Secret,
        except: Option<AccountId>,
    ) -> Result<(), AccountError> {
        for account in self.records.list_accounts().await? {
            if account.provider_id != *provider || Some(account.id) == except {
                continue;
            }
            let Some(reference) = account.secret_ref else {
                continue;
            };
            if self
                .secrets
                .read(reference)?
                .is_some_and(|other| other.expose() == secret.expose())
            {
                return Err(AccountError::CredentialInUse);
            }
        }
        Ok(())
    }

    /// Best effort: the caller already returns the original error, and a record that stays is visible.
    async fn undo(&self, account: &Account) {
        let _ = self.records.delete_account(account.id).await;
    }
}

fn build(new: NewAccount, secret_ref: Option<SecretRef>, now: UtcDateTime) -> Account {
    Account {
        id: AccountId::new(Uuid::new_v4()),
        provider_id: new.provider_id,
        alias: new.alias,
        color: new.color,
        secret_ref,
        identity_hash: None,
        paused: false,
        created_at: now,
    }
}

#[cfg(test)]
#[allow(clippy::unused_async_trait_impl)] // The fakes answer at once.
mod tests {
    use std::{
        collections::{HashMap, HashSet},
        io,
        path::PathBuf,
        sync::{
            Mutex,
            atomic::{AtomicBool, Ordering::SeqCst},
        },
    };

    use super::*;
    use crate::RevokeError;

    /// Every port in memory, with one step that can be made to fail.
    #[derive(Default)]
    struct Fake {
        accounts: Mutex<Vec<Account>>,
        secrets: Mutex<HashMap<SecretRef, String>>,
        profiles: Mutex<HashSet<AccountId>>,
        failing: Mutex<Option<DeletionStep>>,
        unreadable: AtomicBool,
        revoked: AtomicBool,
    }

    impl Fake {
        fn fails(&self, step: DeletionStep) -> bool {
            *self.failing.lock().unwrap() == Some(step)
        }
    }

    impl AccountRepository for &Fake {
        async fn add_account(&self, account: &Account) -> Result<(), StoreError> {
            let mut all = self.accounts.lock().unwrap();
            if all
                .iter()
                .any(|a| a.alias == account.alias && a.provider_id == account.provider_id)
            {
                return Err(StoreError::Duplicate);
            }
            all.push(account.clone());
            Ok(())
        }
        async fn get_account(&self, id: AccountId) -> Result<Option<Account>, StoreError> {
            Ok(self.list_accounts().await?.into_iter().find(|a| a.id == id))
        }
        async fn list_accounts(&self) -> Result<Vec<Account>, StoreError> {
            if self.unreadable.load(SeqCst) {
                return Err(StoreError::Unavailable);
            }
            Ok(self.accounts.lock().unwrap().clone())
        }
        async fn update_account(
            &self,
            id: AccountId,
            changes: &AccountChanges,
        ) -> Result<(), StoreError> {
            if self.fails(DeletionStep::Pause) {
                return Err(StoreError::Unavailable);
            }
            let mut all = self.accounts.lock().unwrap();
            all.iter_mut()
                .find(|a| a.id == id)
                .ok_or(StoreError::NotFound)?
                .paused = changes.paused;
            Ok(())
        }
        async fn set_identity(&self, id: AccountId, hash: &str) -> Result<(), StoreError> {
            let mut all = self.accounts.lock().unwrap();
            if all
                .iter()
                .any(|a| a.id != id && a.identity_hash.as_deref() == Some(hash))
            {
                return Err(StoreError::Duplicate);
            }
            let found = all.iter_mut().find(|a| a.id == id);
            found.ok_or(StoreError::NotFound)?.identity_hash = Some(hash.to_owned());
            Ok(())
        }
        async fn delete_account(&self, id: AccountId) -> Result<(), StoreError> {
            if self.fails(DeletionStep::Records) {
                return Err(StoreError::Unavailable);
            }
            self.accounts.lock().unwrap().retain(|a| a.id != id);
            Ok(())
        }
    }

    impl SecretStore for &Fake {
        fn write(&self, reference: SecretRef, secret: &Secret) -> Result<(), SecretStoreError> {
            if self.fails(DeletionStep::Secret) {
                return Err(SecretStoreError(5));
            }
            self.secrets
                .lock()
                .unwrap()
                .insert(reference, secret.expose().to_owned());
            Ok(())
        }
        fn read(&self, reference: SecretRef) -> Result<Option<Secret>, SecretStoreError> {
            Ok(self
                .secrets
                .lock()
                .unwrap()
                .get(&reference)
                .map(|s| Secret::new(s).ok().unwrap()))
        }
        fn delete(&self, reference: SecretRef) -> Result<(), SecretStoreError> {
            if self.fails(DeletionStep::Secret) {
                return Err(SecretStoreError(5));
            }
            self.secrets.lock().unwrap().remove(&reference);
            Ok(())
        }
        fn list(&self) -> Result<Vec<SecretRef>, SecretStoreError> {
            Ok(self.secrets.lock().unwrap().keys().copied().collect())
        }
    }

    impl ProfileStore for &Fake {
        fn create(&self, id: AccountId) -> Result<PathBuf, ProfileError> {
            if self.fails(DeletionStep::Profile) {
                return Err(io::Error::other("disk").into());
            }
            self.profiles.lock().unwrap().insert(id);
            Ok(PathBuf::new())
        }
        fn remove(&self, id: AccountId) -> Result<(), ProfileError> {
            if self.fails(DeletionStep::Profile) {
                return Err(ProfileError::Unsafe);
            }
            self.profiles.lock().unwrap().remove(&id);
            Ok(())
        }
    }

    impl ProviderSessions for &Fake {
        async fn revoke(&self, _: &Account) -> Result<(), RevokeError> {
            if self.fails(DeletionStep::Revoke) {
                Err(RevokeError)
            } else {
                self.revoked.store(true, SeqCst);
                Ok(())
            }
        }
    }

    type Service<'a> = AccountService<&'a Fake, &'a Fake, &'a Fake, &'a Fake>;

    fn service(fake: &Fake) -> Service<'_> {
        AccountService {
            records: fake,
            secrets: fake,
            profiles: fake,
            sessions: fake,
        }
    }

    fn new(alias: &str) -> NewAccount {
        NewAccount {
            provider_id: ProviderId::new("opencode-go").unwrap(),
            alias: Alias::new(alias).unwrap(),
            color: "teal".into(),
        }
    }

    fn secret(text: &str) -> Secret {
        Secret::new(text).ok().unwrap()
    }

    const NOW: UtcDateTime = UtcDateTime::UNIX_EPOCH;

    #[tokio::test]
    async fn the_same_credential_cannot_be_added_twice() {
        let fake = Fake::default();
        let s = service(&fake);
        let a = s
            .add_with_secret(new("a"), &secret("one"), NOW)
            .await
            .unwrap();
        let again = s.add_with_secret(new("b"), &secret("one"), NOW).await;
        assert!(matches!(again, Err(AccountError::CredentialInUse)));
        let b = s
            .add_with_secret(new("b"), &secret("two"), NOW)
            .await
            .unwrap();
        assert!(matches!(
            s.replace_secret(b.id, &secret("one")).await,
            Err(AccountError::CredentialInUse)
        ));
        s.replace_secret(a.id, &secret("one")).await.unwrap();
        s.replace_secret(a.id, &secret("three")).await.unwrap();
        assert_eq!(
            fake.secrets.lock().unwrap()[&a.secret_ref.unwrap()],
            "three"
        );
    }

    #[tokio::test]
    async fn a_failed_addition_leaves_nothing() {
        let fake = Fake::default();
        let s = service(&fake);
        s.add_with_secret(new("a"), &secret("one"), NOW)
            .await
            .unwrap();
        assert!(
            s.add_with_secret(new("a"), &secret("two"), NOW)
                .await
                .is_err()
        );
        *fake.failing.lock().unwrap() = Some(DeletionStep::Secret);
        assert!(
            s.add_with_secret(new("b"), &secret("two"), NOW)
                .await
                .is_err()
        );
        *fake.failing.lock().unwrap() = Some(DeletionStep::Profile);
        assert!(s.add_with_profile(new("c"), NOW).await.is_err());
        assert_eq!(fake.accounts.lock().unwrap().len(), 1);
        assert_eq!(fake.secrets.lock().unwrap().len(), 1);
        assert!(fake.profiles.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_deletion_that_stops_can_be_repeated() {
        for step in [
            DeletionStep::Pause,
            DeletionStep::Revoke,
            DeletionStep::Secret,
            DeletionStep::Profile,
            DeletionStep::Records,
        ] {
            let fake = Fake::default();
            let s = service(&fake);
            let kept = s
                .add_with_secret(new("kept"), &secret("one"), NOW)
                .await
                .unwrap();
            let id = s
                .add_with_secret(new("gone"), &secret("two"), NOW)
                .await
                .unwrap()
                .id;
            fake.profiles.lock().unwrap().insert(id);

            *fake.failing.lock().unwrap() = Some(step);
            assert_eq!(
                s.delete(id, Revocation::Required).await,
                Err(DeletionError::StoppedAt(step))
            );
            let listed = fake
                .accounts
                .lock()
                .unwrap()
                .iter()
                .find(|a| a.id == id)
                .cloned();
            assert_eq!(
                listed.map(|a| a.paused),
                Some(step != DeletionStep::Pause),
                "{step:?}"
            );

            *fake.failing.lock().unwrap() = None;
            let report = s.delete(id, Revocation::Required).await.unwrap();
            assert_eq!(
                report,
                DeletionReport {
                    session_revoked: true,
                    credential_deleted: true
                }
            );
            assert_eq!(*fake.accounts.lock().unwrap(), std::slice::from_ref(&kept));
            assert_eq!(fake.secrets.lock().unwrap().len(), 1);
            assert!(fake.profiles.lock().unwrap().is_empty());
            assert_eq!(
                s.delete(id, Revocation::Required).await,
                Err(DeletionError::NotFound)
            );
        }
    }

    #[tokio::test]
    async fn only_credentials_without_an_account_are_orphans() {
        let fake = Fake::default();
        let s = service(&fake);
        let kept = s
            .add_with_secret(new("kept"), &secret("one"), NOW)
            .await
            .unwrap();
        s.add_manual(new("manual"), NOW).await.unwrap();
        (&fake)
            .write(SecretRef::random(), &secret("left-behind"))
            .unwrap();
        fake.unreadable.store(true, SeqCst);
        assert!(s.remove_orphan_secrets().await.is_err());
        assert_eq!(fake.secrets.lock().unwrap().len(), 2);
        fake.unreadable.store(false, SeqCst);
        assert_eq!(s.remove_orphan_secrets().await.unwrap(), 1);
        assert_eq!(
            (&fake).list().unwrap(),
            [kept.secret_ref.unwrap()],
            "the credential of the account stays"
        );
    }

    #[tokio::test]
    async fn an_account_with_a_profile_syncs_only_after_its_owner_signed_in() {
        let fake = Fake::default();
        let s = service(&fake);
        let a = s.add_with_profile(new("a"), NOW).await.unwrap();
        let b = s.add_with_profile(new("b"), NOW).await.unwrap();
        assert!(a.paused);
        s.finish_sign_in(a.id, "one").await.unwrap();
        let state = |id| {
            let all = fake.accounts.lock().unwrap();
            let found = all.iter().find(|x| x.id == id).unwrap();
            (found.paused, found.identity_hash.clone())
        };
        assert_eq!(state(a.id), (false, Some("one".into())));

        let twice = s.finish_sign_in(b.id, "one").await;
        assert!(matches!(
            twice,
            Err(AccountError::Store(StoreError::Duplicate))
        ));
        assert_eq!(state(b.id), (true, None));
        let other = s.finish_sign_in(a.id, "two").await;
        assert!(matches!(other, Err(AccountError::OtherIdentity)));

        // Signing in again does not resume what the user paused.
        let paused = AccountChanges {
            alias: a.alias.clone(),
            color: a.color.clone(),
            paused: true,
        };
        (&fake).update_account(a.id, &paused).await.unwrap();
        s.finish_sign_in(a.id, "one").await.unwrap();
        assert_eq!(state(a.id), (true, Some("one".into())));
    }

    #[tokio::test]
    async fn signing_in_again_never_leaves_the_session_of_someone_else() {
        // Who has the session, whether it can be closed; whether it was closed, whether the account is paused.
        for (current, closes, closed, paused) in [
            (Some("owner"), true, false, false),
            (Some("other"), true, true, false),
            (None, true, true, false),
            (None, false, false, true),
        ] {
            let fake = Fake::default();
            let s = service(&fake);
            let id = s.add_with_profile(new("a"), NOW).await.unwrap().id;
            s.finish_sign_in(id, "owner").await.unwrap();
            let is_paused = || fake.accounts.lock().unwrap()[0].paused;

            let before = s.begin_sign_in_again(id).await.unwrap();
            assert!(!before.paused && is_paused());
            if !closes {
                *fake.failing.lock().unwrap() = Some(DeletionStep::Revoke);
            }
            s.settle_sign_in(&before, current).await.unwrap();
            assert_eq!(fake.revoked.load(SeqCst), closed, "{current:?}");
            assert_eq!(is_paused(), paused, "{current:?}");
        }
    }

    #[tokio::test]
    async fn an_account_without_an_owner_never_keeps_an_unknown_session() {
        let fake = Fake::default();
        let s = service(&fake);
        let id = s.add_with_profile(new("a"), NOW).await.unwrap().id;
        let before = s.begin_sign_in_again(id).await.unwrap();
        s.settle_sign_in(&before, None).await.unwrap();
        assert!(fake.revoked.load(SeqCst));
        assert!(fake.accounts.lock().unwrap()[0].paused);
    }

    #[tokio::test]
    async fn the_user_can_delete_when_the_provider_does_not_answer() {
        let fake = Fake::default();
        let s = service(&fake);
        let id = s.add_with_profile(new("a"), NOW).await.unwrap().id;
        *fake.failing.lock().unwrap() = Some(DeletionStep::Revoke);
        let report = s.delete(id, Revocation::Skip).await.unwrap();
        assert_eq!(
            report,
            DeletionReport {
                session_revoked: false,
                credential_deleted: false
            }
        );
        assert!(fake.accounts.lock().unwrap().is_empty());
    }
}
