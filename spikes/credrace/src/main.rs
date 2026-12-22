// DISPOSABLE SPIKE - not production code. Made-up values under "ArgosSpike/". Deletes everything it writes.
// Counts deletions that report success but do not hold. Args: parallel|locked|procs|clean
use std::{ptr, sync::Mutex, thread};
use windows_sys::Win32::{Foundation::*, Security::Credentials::*};
static LOCK: Mutex<()> = Mutex::new(());
fn w(s: &str) -> Vec<u16> { s.encode_utf16().chain([0]).collect() }
fn write(n: &str, len: usize) -> bool { unsafe {
    let (mut t, mut u, b) = (w(n), w("Argos"), vec![b'k'; len]);
    let c = CREDENTIALW { Type: CRED_TYPE_GENERIC, TargetName: t.as_mut_ptr(), CredentialBlobSize: len as u32, CredentialBlob: b.as_ptr().cast_mut(), Persist: CRED_PERSIST_LOCAL_MACHINE, UserName: u.as_mut_ptr(), ..Default::default() };
    CredWriteW(&c, 0) != 0 } }
fn exists(n: &str) -> bool { unsafe { let mut p = ptr::null_mut(); let r = CredReadW(w(n).as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) != 0; if r { CredFree(p.cast()) } r } }
fn delete(n: &str) -> u32 { unsafe { if CredDeleteW(w(n).as_ptr(), CRED_TYPE_GENERIC, 0) != 0 { 0 } else { GetLastError() } } }
fn main() {
    let mode = std::env::args().nth(1).unwrap_or_default();
    if mode == "clean" { return clean(); }
    let locked = mode == "locked";
    let hs: Vec<_> = (0..if mode == "procs" { 1 } else { 4 }).map(|t| thread::spawn(move || {
        let (mut lost, mut at_once, mut later, mut code) = (0, 0, 0, [0; 2]);
        let mut names = vec![];
        for i in 0..40 {
            let n = format!("ArgosSpike/{}-{t}-{i}", std::process::id());
            let run = |f: &mut dyn FnMut()| { let _g = locked.then(|| LOCK.lock().unwrap()); f() };
            run(&mut || { write(&n, if t % 2 == 0 { 5 } else { 2560 }); });
            run(&mut || if !exists(&n) { lost += 1 });
            run(&mut || { let c = delete(&n); code[(c != 0) as usize] += 1; });
            run(&mut || if exists(&n) { at_once += 1 });
            names.push(n);
        }
        thread::sleep(std::time::Duration::from_millis(700));
        for n in &names { if exists(n) { later += 1 } }
        (lost, at_once, later, code)
    })).collect();
    for h in hs { let (l, a, b, c) = h.join().unwrap(); println!("{mode}: of 40, write lost {l}, still there at once {a}, later {b}, delete ok/err {c:?}"); }
}
/// Removes only entries of this spike and of our tests: the value must be one of the made-up ones.
fn clean() { unsafe {
    let (mut n, mut p) = (0, ptr::null_mut());
    if CredEnumerateW(w("Argos*").as_ptr(), 0, &mut n, &mut p) == 0 { return println!("nothing left") }
    let (mut done, mut kept) = (0, 0);
    for i in 0..n as usize { let c = &**p.add(i);
        let v = std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize);
        let ours = [&b"other"[..], b"second", "first-ñ".as_bytes()].contains(&v) || (!v.is_empty() && v.iter().all(|b| *b == b'k'));
        if ours && CredDeleteW(c.TargetName, CRED_TYPE_GENERIC, 0) != 0 { done += 1 } else { kept += 1 } }
    CredFree(p.cast()); println!("cleaned {done}, erased or other {kept}");
} }
