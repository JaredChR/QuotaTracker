use std::{ffi::OsString, io, path::PathBuf, process::Stdio, sync::Arc, time::Duration};

use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout},
    sync::{OwnedSemaphorePermit, Semaphore},
    time::{Instant, timeout_at},
};

use crate::{
    Program, environment,
    job::{Job, resume},
};

const CREATE_SUSPENDED: u32 = 0x0000_0004;
/// How much of standard error is kept. The rest is read and forgotten.
const MAX_ERRORS: u64 = 64 * 1024;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// What to run. Arguments are constants of the adapter, never text from a user or a provider.
#[derive(Debug, Clone, Copy)]
pub struct Command<'a> {
    /// The verified executable.
    pub program: &'a Program,
    /// Its arguments.
    pub args: &'static [&'static str],
    /// Variables added to the clean environment, such as the profile directory.
    pub env: &'a [(&'static str, OsString)],
}

/// Limits of one execution.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Total time, from start to end.
    pub deadline: Duration,
    /// Most bytes accepted from the program.
    pub max_output: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            deadline: Duration::from_secs(45),
            max_output: 1024 * 1024,
        }
    }
}

/// Result of a program that ended by itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Output {
    /// Exit code. `None` when Windows gives none.
    pub code: Option<i32>,
    /// Standard output. It may hold personal data: parse it, never log it.
    pub stdout: Vec<u8>,
    /// The start of standard error, only to tell one failure from another. Never log it.
    pub stderr: Vec<u8>,
}

/// An execution failed. It never carries program output.
#[derive(Debug, thiserror::Error)]
pub enum RunError {
    /// The program could not start.
    #[error("the program could not start: {}", .0.kind())]
    Start(#[source] io::Error),
    /// The deadline passed. Every process was ended.
    #[error("the program did not finish in time")]
    Timeout,
    /// The program wrote too much. Every process was ended.
    #[error("the program wrote too much output")]
    TooMuchOutput,
    /// The program closed the conversation.
    #[error("the program ended unexpectedly")]
    Closed,
}

/// Runs one program at a time, unless [`Runner::at_once`] says otherwise, because each start is heavy.
#[derive(Debug, Clone)]
pub struct Runner {
    turn: Arc<Semaphore>,
    work_dir: PathBuf,
    limits: Limits,
}

impl Runner {
    /// Uses `work_dir`, an empty directory of this app, as the current directory of every program.
    #[must_use]
    pub fn new(work_dir: PathBuf, limits: Limits) -> Self {
        Self {
            turn: Arc::new(Semaphore::new(1)),
            work_dir,
            limits,
        }
    }

    /// Lets several programs run at once, for accounts that share nothing.
    #[must_use]
    pub fn at_once(mut self, programs: usize) -> Self {
        self.turn = Arc::new(Semaphore::new(programs));
        self
    }

    /// Runs a program with no input until it ends. Processes that it leaves behind are ended too.
    /// Dropping the future ends everything.
    ///
    /// # Errors
    /// Fails when the program cannot start, takes too long or writes too much.
    pub async fn run(&self, command: Command<'_>) -> Result<Output, RunError> {
        let mut started = self.start(command, Stdio::null(), Stdio::piped()).await?;
        let mut stdout = started.child.stdout.take().ok_or(RunError::Closed)?;
        let mut stderr = started.child.stderr.take().ok_or(RunError::Closed)?;
        let work = async {
            let read = read_all(&mut stdout, self.limits.max_output);
            let read_errors = async {
                let mut start = Vec::new();
                let mut limited = (&mut stderr).take(MAX_ERRORS);
                limited
                    .read_to_end(&mut start)
                    .await
                    .map_err(|_| RunError::Closed)?;
                // A full pipe would stop the program.
                tokio::io::copy(&mut stderr, &mut tokio::io::sink())
                    .await
                    .map_err(|_| RunError::Closed)?;
                Ok(start)
            };
            let wait = async {
                let status = started.child.wait().await.map_err(RunError::Start);
                // A child left behind could keep the pipe open forever.
                started.job.terminate();
                status
            };
            let (stdout, stderr, status) = tokio::try_join!(read, read_errors, wait)?;
            Ok(Output {
                code: status.code(),
                stdout,
                stderr,
            })
        };
        timeout_at(started.deadline, work)
            .await
            .unwrap_or(Err(RunError::Timeout))
    }

    /// Starts a program to talk with it line by line. Dropping the session ends every process.
    ///
    /// # Errors
    /// Fails when the program cannot start.
    pub async fn open(&self, command: Command<'_>) -> Result<Session, RunError> {
        let mut started = self.start(command, Stdio::piped(), Stdio::null()).await?;
        let stdin = started.child.stdin.take().ok_or(RunError::Closed)?;
        let stdout = started.child.stdout.take().ok_or(RunError::Closed)?;
        Ok(Session {
            started,
            stdin,
            stdout: BufReader::new(stdout),
            left: self.limits.max_output,
        })
    }

    async fn start(
        &self,
        command: Command<'_>,
        stdin: Stdio,
        stderr: Stdio,
    ) -> Result<Started, RunError> {
        let turn = Arc::clone(&self.turn)
            .acquire_owned()
            .await
            .map_err(|_| RunError::Closed)?;
        let job = Job::new().map_err(RunError::Start)?;
        // Suspended, so that it cannot create a child before it belongs to the job.
        let child = tokio::process::Command::new(command.program.path())
            .args(command.args)
            .env_clear()
            .envs(environment::clean())
            .envs(command.env.iter().map(|(name, value)| (name, value)))
            .current_dir(&self.work_dir)
            .stdin(stdin)
            .stdout(Stdio::piped())
            .stderr(stderr)
            .kill_on_drop(true)
            .creation_flags(CREATE_SUSPENDED | CREATE_NO_WINDOW)
            .spawn()
            .map_err(RunError::Start)?;
        let gone = || RunError::Start(io::ErrorKind::NotFound.into());
        job.add(child.raw_handle().ok_or_else(gone)?)
            .map_err(RunError::Start)?;
        resume(child.id().ok_or_else(gone)?).map_err(RunError::Start)?;
        Ok(Started {
            job,
            child,
            deadline: Instant::now() + self.limits.deadline,
            _turn: turn,
        })
    }
}

/// Fields are dropped in order: the processes end before the next program gets its turn.
struct Started {
    job: Job,
    child: Child,
    deadline: Instant,
    _turn: OwnedSemaphorePermit,
}

/// A running program. The deadline covers the whole conversation.
pub struct Session {
    started: Started,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    left: usize,
}

impl Session {
    /// Identifier of the process, to check who owns a local port.
    #[must_use]
    pub fn process_id(&self) -> Option<u32> {
        self.started.child.id()
    }

    /// Sends one line.
    ///
    /// # Errors
    /// Fails when the program ended or the deadline passed.
    pub async fn send_line(&mut self, line: &str) -> Result<(), RunError> {
        self.send(format!("{line}\n").as_bytes()).await
    }

    /// Sends bytes as they are.
    ///
    /// # Errors
    /// Fails when the program ended or the deadline passed.
    pub async fn send(&mut self, bytes: &[u8]) -> Result<(), RunError> {
        let work = async {
            self.stdin.write_all(bytes).await?;
            self.stdin.flush().await
        };
        let result = timeout_at(self.started.deadline, work)
            .await
            .map_err(|_| RunError::Timeout)?;
        result.map_err(|_| RunError::Closed)
    }

    /// Receives one line without its ending.
    ///
    /// # Errors
    /// Fails when the program ended, the deadline passed or the output is too large.
    pub async fn read_line(&mut self) -> Result<Vec<u8>, RunError> {
        let mut line = Vec::new();
        let limit = u64::try_from(self.left)
            .unwrap_or(u64::MAX)
            .saturating_add(1);
        let mut limited = (&mut self.stdout).take(limit);
        let work = limited.read_until(b'\n', &mut line);
        let result = timeout_at(self.started.deadline, work)
            .await
            .map_err(|_| RunError::Timeout)?;
        result.map_err(|_| RunError::Closed)?;
        self.left = self
            .left
            .checked_sub(line.len())
            .ok_or(RunError::TooMuchOutput)?;
        // Without its ending the line was cut, so it must not be parsed.
        if line.pop() != Some(b'\n') {
            return Err(RunError::Closed);
        }
        if line.last() == Some(&b'\r') {
            line.pop();
        }
        Ok(line)
    }

    /// Receives exactly `length` bytes.
    ///
    /// # Errors
    /// Fails when the program ended, the deadline passed or the output is too large.
    pub async fn read_exact(&mut self, length: usize) -> Result<Vec<u8>, RunError> {
        self.left = self
            .left
            .checked_sub(length)
            .ok_or(RunError::TooMuchOutput)?;
        let mut bytes = vec![0; length];
        timeout_at(self.started.deadline, self.stdout.read_exact(&mut bytes))
            .await
            .map_err(|_| RunError::Timeout)?
            .map_err(|_| RunError::Closed)?;
        Ok(bytes)
    }

    /// Closes the input, gives the program a moment to end by itself and then ends what is left.
    pub async fn finish(self) {
        const GRACE: Duration = Duration::from_secs(2);
        let Self {
            mut started,
            stdin,
            mut stdout,
            left,
        } = self;
        drop(stdin);
        // A program may still write a last message, and a full pipe would stop it.
        let drain = async {
            let mut limited = (&mut stdout).take(u64::try_from(left).unwrap_or(u64::MAX));
            let _ = tokio::io::copy(&mut limited, &mut tokio::io::sink()).await;
            // Only the exit or the grace period ends the wait.
            std::future::pending::<()>().await;
        };
        // A child left behind could keep the pipe open, so the end of output is not awaited.
        let work = async {
            tokio::select! {
                _ = started.child.wait() => {}
                () = drain => {}
            }
        };
        let _ = tokio::time::timeout(GRACE, work).await;
        drop(stdout);
    }
}

async fn read_all(source: &mut (impl AsyncRead + Unpin), max: usize) -> Result<Vec<u8>, RunError> {
    let mut bytes = Vec::new();
    let limit = u64::try_from(max).unwrap_or(u64::MAX).saturating_add(1);
    source
        .take(limit)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| RunError::Closed)?;
    if bytes.len() > max {
        Err(RunError::TooMuchOutput)
    } else {
        Ok(bytes)
    }
}
