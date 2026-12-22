/// Removes terminal sequences: colours, cursor movement and window titles.
#[must_use]
pub fn strip_ansi(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            result.push(c);
            continue;
        }
        match chars.next() {
            // CSI: ends with a byte from `@` to `~`.
            Some('[') => while chars.next().is_some_and(|c| !('@'..='~').contains(&c)) {},
            // OSC: ends with BEL or with ESC and a backslash.
            Some(']') => {
                while let Some(c) = chars.next() {
                    if c == '\u{7}' {
                        break;
                    }
                    if c == '\u{1b}' {
                        chars.next_if_eq(&'\\');
                        break;
                    }
                }
            }
            // Any other sequence is one more character.
            _ => {}
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_sequences_are_removed() {
        for (noisy, clean) in [
            ("\u{1b}[1;32m{\"a\":1}\u{1b}[0m", "{\"a\":1}"),
            ("\u{1b}]0;title\u{7}ok", "ok"),
            ("\u{1b}]8;;http://x\u{1b}\\link", "link"),
            ("a\u{1b}[?25lb", "ab"),
            ("[1m stays ñ]", "[1m stays ñ]"),
            ("cut\u{1b}[3", "cut"),
            ("cut\u{1b}", "cut"),
        ] {
            assert_eq!(strip_ansi(noisy), clean);
        }
    }
}
