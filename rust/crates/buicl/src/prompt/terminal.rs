//! Terminal mechanics: incremental UTF-8 decode, stdin polling and raw mode.
//!
//! Raw-mode entry/restore and polling have Unix and non-Unix (line-input
//! fallback) variants selected by `cfg`, mirroring the TypeScript streams.
/// Decode as much UTF-8 as is complete; the incomplete tail (if any) goes
/// into `leftover`. Invalid bytes become U+FFFD, like Node's StringDecoder.
pub(super) fn decode_utf8_partial(bytes: &[u8], leftover: &mut Vec<u8>) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => {
            leftover.clear();
            text.to_string()
        }
        Err(error) => {
            let valid_up_to = error.valid_up_to();
            let mut out = String::from_utf8_lossy(&bytes[..valid_up_to]).into_owned();
            match error.error_len() {
                None => {
                    leftover.clear();
                    leftover.extend_from_slice(&bytes[valid_up_to..]);
                }
                Some(_) => {
                    out.push_str(&decode_utf8_lossy_tail(&bytes[valid_up_to..]));
                    leftover.clear();
                }
            }
            out
        }
    }
}

fn decode_utf8_lossy_tail(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// Poll fd 0 for readability (`poll` with a millisecond timeout).
#[cfg(unix)]
pub(super) fn poll_stdin(timeout_ms: i32) -> bool {
    #[repr(C)]
    struct PollFd {
        fd: i32,
        events: i16,
        revents: i16,
    }
    extern "C" {
        fn poll(fds: *mut PollFd, nfds: u64, timeout: i32) -> i32;
    }
    let mut pfd = PollFd {
        fd: 0,
        events: 1,
        revents: 0,
    };
    let rc = unsafe { poll(&mut pfd, 1, timeout_ms) };
    rc > 0 && pfd.revents & 1 != 0
}

#[cfg(not(unix))]
pub(super) fn poll_stdin(_timeout_ms: i32) -> bool {
    false
}

// --------------------------------------------------------------- raw mode

pub(super) struct RawGuard {
    #[cfg(unix)]
    saved: [u8; 256],
}

/// Save fd 0 termios and switch to raw mode. The broad byte buffer absorbs
/// either the Linux or macOS `struct termios`; the flag words share their
/// layout (iflag, oflag, cflag, lflag), and VMIN/VTIME indices are per-OS.
#[cfg(unix)]
pub(super) fn raw_mode_enable() -> Option<RawGuard> {
    extern "C" {
        fn tcgetattr(fd: i32, termios: *mut u8) -> i32;
        fn tcsetattr(fd: i32, action: i32, termios: *const u8) -> i32;
    }
    let mut saved = [0u8; 256];
    if unsafe { tcgetattr(0, saved.as_mut_ptr()) } != 0 {
        return None;
    }
    let mut raw = saved;
    let read_u32 =
        |buf: &[u8; 256], off: usize| u32::from_ne_bytes(buf[off..off + 4].try_into().unwrap());
    let write_u32 = |buf: &mut [u8; 256], off: usize, value: u32| {
        buf[off..off + 4].copy_from_slice(&value.to_ne_bytes());
    };

    #[cfg(target_os = "linux")]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 6usize, 5usize,
    );
    #[cfg(target_os = "macos")]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 8usize, 9usize,
    );
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    let (brkint, icrnl, inpck, istrip, ixon, opost, cs8, echo, icanon, iexten, isig, vmin, vtime) = (
        0x0002u32, 0x0100u32, 0x0010u32, 0x0020u32, 0x0400u32, 0x0001u32, 0x0030u32, 0x0008u32,
        0x0002u32, 0x8000u32, 0x0001u32, 6usize, 5usize,
    );

    let iflag = read_u32(&raw, 0);
    write_u32(
        &mut raw,
        0,
        iflag & !(brkint | icrnl | inpck | istrip | ixon),
    );
    let oflag = read_u32(&raw, 4);
    write_u32(&mut raw, 4, oflag & !opost);
    let cflag = read_u32(&raw, 8);
    write_u32(&mut raw, 8, cflag | cs8);
    let lflag = read_u32(&raw, 12);
    write_u32(&mut raw, 12, lflag & !(echo | icanon | iexten | isig));
    // c_cc starts after the four flag words and the line-discipline byte.
    let cc = 17usize;
    if cc + vmin < raw.len() {
        raw[cc + vmin] = 1;
    }
    if cc + vtime < raw.len() {
        raw[cc + vtime] = 0;
    }
    if unsafe { tcsetattr(0, 0, raw.as_ptr()) } != 0 {
        return None;
    }
    Some(RawGuard { saved })
}

#[cfg(not(unix))]
pub(super) fn raw_mode_enable() -> Option<RawGuard> {
    None
}

#[cfg(unix)]
pub(super) fn raw_mode_restore(guard: &RawGuard) {
    extern "C" {
        fn tcsetattr(fd: i32, action: i32, termios: *const u8) -> i32;
    }
    unsafe {
        tcsetattr(0, 0, guard.saved.as_ptr());
    }
}

#[cfg(not(unix))]
pub(super) fn raw_mode_restore(_guard: &RawGuard) {}
