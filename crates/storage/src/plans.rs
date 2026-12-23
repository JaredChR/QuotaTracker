use app_core::{
    AccountRule, Billing, PlanKind, PlanRepository, Price, StoreError, Subscription, parse_day,
};
use core_domain::AccountId;

use crate::{Database, domain_error, store_error};

impl PlanRepository for Database {
    async fn subscriptions(&self) -> Result<Vec<(AccountId, Subscription)>, StoreError> {
        let rows = sqlx::query!(
            "SELECT account_id, plan, kind, price_minor, currency, billing, renews_on FROM subscription"
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                let day = |text: String| parse_day(&text).ok_or(StoreError::InvalidData);
                let subscription = Subscription {
                    plan: row.plan,
                    kind: match row.kind.as_str() {
                        "paid" => PlanKind::Paid,
                        "free" => PlanKind::Free,
                        "student" => PlanKind::Student,
                        _ => return Err(StoreError::InvalidData),
                    },
                    price: row
                        .price_minor
                        .zip(row.currency)
                        .map(|(minor, currency)| Price { minor, currency }),
                    billing: match row.billing.as_str() {
                        "monthly" => Billing::Monthly,
                        "yearly" => Billing::Yearly,
                        _ => return Err(StoreError::InvalidData),
                    },
                    renews_on: row.renews_on.map(day).transpose()?,
                };
                let id = AccountId::parse(&row.account_id).map_err(domain_error)?;
                Ok((id, subscription))
            })
            .collect()
    }

    async fn set_subscription(
        &self,
        id: AccountId,
        subscription: Option<&Subscription>,
    ) -> Result<(), StoreError> {
        let id = id.to_string();
        let result = match subscription {
            None => {
                sqlx::query!("DELETE FROM subscription WHERE account_id = ?", id)
                    .execute(&self.writer)
                    .await
            }
            Some(new) if !new.is_valid() => return Err(StoreError::InvalidData),
            Some(new) => {
                let kind = match new.kind {
                    PlanKind::Paid => "paid",
                    PlanKind::Free => "free",
                    PlanKind::Student => "student",
                };
                let billing = match new.billing {
                    Billing::Monthly => "monthly",
                    Billing::Yearly => "yearly",
                };
                let price = new.price.as_ref().map(|price| price.minor);
                let currency = new.price.as_ref().map(|price| price.currency.as_str());
                let renews_on = new.renews_on.map(|day| day.to_string());
                sqlx::query!(
                    "INSERT INTO subscription (account_id, plan, kind, price_minor, currency, billing, renews_on)
                     VALUES (?, ?, ?, ?, ?, ?, ?)
                     ON CONFLICT (account_id) DO UPDATE SET plan = excluded.plan, kind = excluded.kind,
                       price_minor = excluded.price_minor, currency = excluded.currency,
                       billing = excluded.billing, renews_on = excluded.renews_on",
                    id,
                    new.plan,
                    kind,
                    price,
                    currency,
                    billing,
                    renews_on
                )
                .execute(&self.writer)
                .await
            }
        };
        result.map(drop).map_err(|e| store_error(&e))
    }

    async fn rules(&self) -> Result<Vec<(AccountId, AccountRule)>, StoreError> {
        let rows = sqlx::query!(
            r#"SELECT account_id, reserve AS "reserve: u8", priority AS "priority: u8" FROM account_rule"#
        )
        .fetch_all(&self.reader)
        .await
        .map_err(|e| store_error(&e))?;
        rows.into_iter()
            .map(|row| {
                let rule = AccountRule {
                    reserve: row.reserve,
                    priority: row.priority,
                };
                Ok((
                    AccountId::parse(&row.account_id).map_err(domain_error)?,
                    rule,
                ))
            })
            .collect()
    }

    async fn set_rule(&self, id: AccountId, rule: AccountRule) -> Result<(), StoreError> {
        if !rule.is_valid() {
            return Err(StoreError::InvalidData);
        }
        let id = id.to_string();
        sqlx::query!(
            "INSERT INTO account_rule (account_id, reserve, priority) VALUES (?, ?, ?)
             ON CONFLICT (account_id) DO UPDATE SET reserve = excluded.reserve, priority = excluded.priority",
            id,
            rule.reserve,
            rule.priority
        )
        .execute(&self.writer)
        .await
        .map_err(|e| store_error(&e))?;
        Ok(())
    }
}
