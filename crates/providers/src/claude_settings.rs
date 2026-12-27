//! Changes one key of the `settings.json` of Claude Code and leaves every other byte as it was.

use std::fmt;

use serde::{
    Deserialize, Deserializer,
    de::{MapAccess, Visitor},
};
use serde_json::value::RawValue;

const KEY: &str = "statusLine";

/// Every member of a JSON object, in order, without changing its text.
struct Members<'a>(Vec<(String, &'a RawValue)>);

impl<'de> Deserialize<'de> for Members<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Object;
        impl<'de> Visitor<'de> for Object {
            type Value = Members<'de>;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut members = Vec::new();
                while let Some(member) = map.next_entry()? {
                    members.push(member);
                }
                Ok(Members(members))
            }
        }
        deserializer.deserialize_map(Object)
    }
}

/// Positions of one member in the text.
#[derive(Clone, Copy)]
struct Place {
    key: usize,
    value: usize,
    end: usize,
}

/// A settings file whose text is known to be an object.
pub(crate) struct Settings<'a> {
    text: &'a str,
    members: Vec<(String, Place)>,
}

impl<'a> Settings<'a> {
    /// `None` when it is not a JSON object or has a repeated key that this module would change.
    pub(crate) fn parse(text: &'a str) -> Option<Self> {
        let Members(found) = serde_json::from_str(text).ok()?;
        let mut from = text.find('{')? + 1;
        let mut members = Vec::with_capacity(found.len());
        for (name, raw) in found {
            // The value is a part of `text`, so the distance between both is its position.
            let value = raw.get().as_ptr() as usize - text.as_ptr() as usize;
            let end = value + raw.get().len();
            // Only spaces and one comma are before a key.
            let key = from + text.get(from..value)?.find('"')?;
            members.push((name, Place { key, value, end }));
            from = end;
        }
        let repeated = members.iter().filter(|(name, _)| name == KEY).count() > 1;
        (!repeated).then_some(Self { text, members })
    }

    /// The text of the value of a key.
    pub(crate) fn get(&self, name: &str) -> Option<&'a str> {
        let (_, place) = self.members.iter().find(|(key, _)| key == name)?;
        self.text.get(place.value..place.end)
    }

    pub(crate) fn status_line(&self) -> Option<&'a str> {
        self.get(KEY)
    }

    /// The text with another status line.
    pub(crate) fn with_status_line(&self, value: &str) -> String {
        if let Some((_, place)) = self.members.iter().find(|(key, _)| key == KEY) {
            return self.splice(place.value, place.end, value);
        }
        let member = format!("\"{KEY}\": {value}");
        match self.members.first() {
            Some((_, first)) => {
                // The same space as before the first member, so that the file keeps its look.
                let open = self.text[..first.key]
                    .rfind('{')
                    .map_or(first.key, |at| at + 1);
                let gap = match &self.text[open..first.key] {
                    "" => " ",
                    gap => gap,
                };
                self.splice(first.key, first.key, &format!("{member},{gap}"))
            }
            None => format!("{{\n  {member}\n}}\n"),
        }
    }

    /// The text without a status line.
    pub(crate) fn without_status_line(&self) -> String {
        let Some(at) = self.members.iter().position(|(key, _)| key == KEY) else {
            return self.text.to_owned();
        };
        let place = self.members[at].1;
        if let Some((_, next)) = self.members.get(at + 1) {
            return self.splice(place.key, next.key, "");
        }
        match at.checked_sub(1).map(|before| self.members[before].1) {
            Some(before) => self.splice(before.end, place.end, ""),
            None => self.splice(place.key, place.end, ""),
        }
    }

    fn splice(&self, from: usize, to: usize, new: &str) -> String {
        format!("{}{new}{}", &self.text[..from], &self.text[to..])
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    const OURS: &str = r#"{"type":"command","command":"x"}"#;

    #[test]
    fn a_new_status_line_can_be_taken_out_again_byte_for_byte() {
        for text in [
            "{\n  \"theme\": \"dark\",\n  \"env\": {\"statusLine\": 1}\n}\n",
            "{\r\n\t\"a\": [1, 2],\r\n\t\"b\": \"}{\\\"\"\r\n}",
            r#"{"a":1}"#,
            r#"  { "ñ" : null , "b":2 }  "#,
        ] {
            let changed = Settings::parse(text).unwrap().with_status_line(OURS);
            let settings = Settings::parse(&changed).unwrap();
            assert_eq!(settings.status_line(), Some(OURS));
            assert_eq!(settings.without_status_line(), text);
            // Nothing else changed.
            let mut expected: Value = serde_json::from_str(text).unwrap();
            expected["statusLine"] = json!({"type": "command", "command": "x"});
            assert_eq!(serde_json::from_str::<Value>(&changed).unwrap(), expected);
        }
    }

    #[test]
    fn an_existing_status_line_is_replaced_in_its_place() {
        let text = "{\n  \"a\": 1,\n  \"statusLine\": { \"type\": \"command\" },\n  \"b\": 2\n}";
        let settings = Settings::parse(text).unwrap();
        let before = settings.status_line().unwrap();
        let changed = settings.with_status_line(OURS);
        let back = Settings::parse(&changed).unwrap().with_status_line(before);
        assert_eq!(back, text);
    }

    #[test]
    fn it_is_removed_from_any_place() {
        for (text, expected) in [
            (r#"{"a":1, "statusLine":2}"#, r#"{"a":1}"#),
            (r#"{"a":1, "statusLine":2, "b":3}"#, r#"{"a":1, "b":3}"#),
            (r#"{"statusLine":2}"#, "{}"),
            (r#"{"a":1}"#, r#"{"a":1}"#),
        ] {
            let settings = Settings::parse(text).unwrap();
            assert_eq!(settings.without_status_line(), expected);
        }
        let new = Settings::parse(" {} ").unwrap().with_status_line(OURS);
        assert_eq!(Settings::parse(&new).unwrap().status_line(), Some(OURS));
    }

    #[test]
    fn files_that_are_not_understood_are_refused() {
        for text in [
            "",
            "[]",
            "{",
            "// comment\n{}",
            "{\"a\":1,}",
            "\u{feff}{}",
            r#"{"statusLine":1,"statusLine":2}"#,
        ] {
            assert!(Settings::parse(text).is_none(), "{text}");
        }
    }
}
