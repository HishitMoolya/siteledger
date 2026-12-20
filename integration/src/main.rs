// The server speaks one JSON request per invocation. Secrets travel via stdin only.
use hmac::{Hmac, Mac};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::Sha256;
use std::io::{self, Read};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Settlement {
    event_id: String,
    project: String,
    invoice: String,
    reference: String,
    amount_paise: u64,
    currency: String,
}
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str, &'static str> {
    v[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or("invalid")
}
fn payment(v: &Value, now: u64) -> Result<Value, &'static str> {
    let body = field(v, "raw")?;
    let timestamp = field(v, "timestamp")?;
    if now.abs_diff(timestamp.parse::<u64>().map_err(|_| "auth")?) > 300 {
        return Err("auth");
    }
    let secret = field(v, "secret")?;
    if secret.len() < 32 {
        return Err("auth");
    }
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).map_err(|_| "auth")?;
    mac.update(timestamp.as_bytes());
    mac.update(b".");
    mac.update(body.as_bytes());
    mac.verify_slice(&hex::decode(field(v, "signature")?).map_err(|_| "auth")?)
        .map_err(|_| "auth")?;
    let s: Settlement = serde_json::from_str(body).map_err(|_| "invalid")?;
    if s.currency != "INR"
        || s.amount_paise == 0
        || s.amount_paise > 1_000_000_000_000
        || !s.invoice.starts_with("INV-")
        || !s.project.starts_with("SL-")
        || s.event_id.is_empty()
        || s.event_id.len() > 120
        || !s
            .event_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
    {
        return Err("invalid");
    }
    Ok(
        json!({"id":s.event_id,"command":{"type":"pay","project":s.project,"ref":s.invoice,"reference":s.reference,"amount":s.amount_paise}}),
    )
}
fn envelope(v: &Value) -> Result<Value, &'static str> {
    let event = &v["event"];
    let command = &v["command"];
    let action = field(command, "type")?;
    let project = field(event, "project")?;
    let id = event["id"].as_u64().ok_or("invalid")?;
    if action != field(event, "action")? {
        return Err("invalid");
    }
    let pair = match action {
        "pay" => Some(("Bank", "Trade receivables")),
        "bill" => Some(("Trade receivables", "Contract revenue")),
        "payout" => Some(("Trade payables", "Bank")),
        "labour" | "receive" | "expense" => Some(("Site costs", "Trade payables")),
        "create" | "quote" | "accept" | "decline" | "request" | "approve" | "reject" | "log"
        | "use" | "close" | "boq" | "measured" => None,
        _ => return Err("invalid"),
    };
    let mut entries = vec![];
    if let Some((dr, cr)) = pair {
        let amount = if action == "receive" || action == "labour" {
            &v["receiptAmount"]
        } else {
            &command["amount"]
        };
        let amount = amount
            .as_u64()
            .filter(|a| *a > 0 && *a <= 1_000_000_000_000)
            .ok_or("invalid")?;
        entries.push(json!({"account":dr,"debit":amount,"credit":0}));
        entries.push(json!({"account":cr,"debit":0,"credit":amount}));
    }
    let record = match action {
        "bill" => format!("INV-{id:03}"),
        "quote" => format!("QT-{id:03}"),
        "request" => format!("PO-{id:03}"),
        _ => command["ref"].as_str().unwrap_or(project).to_owned(),
    };
    Ok(
        json!({"specversion":"1.0","source":"urn:siteledger:operations","id":id.to_string(),
      "type":format!("in.siteledger.{action}.v1"),"time":event["created"],"subject":project,
      "datacontenttype":"application/json","data":{"event":event,"command":command,"record":record,
      "currency":"INR","unit":"paise","entries":entries,"origin":v["origin"]}}),
    )
}
fn main() {
    let input: Value =
        serde_json::from_reader(io::stdin().lock().take(1024 * 1024)).unwrap_or_default();
    let out = match input["op"].as_str() {
        Some("payment") => payment(
            &input,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
        ),
        Some("event") => envelope(&input),
        _ => Err("invalid"),
    };
    println!("{}", out.unwrap_or_else(|e| json!({"error":e})));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn receipts_need_a_real_order_total() {
        let mut input = json!({"event":{"project":"SL-001","id":5,"action":"receive"},"command":{"type":"receive","ref":"PO-004"}});
        assert!(envelope(&input).is_err());
        input["receiptAmount"] = json!(8000);
        let out = envelope(&input).unwrap();
        assert_eq!(out["data"]["entries"][0]["debit"], 8000);
        assert_eq!(out["data"]["entries"][1]["credit"], 8000);
    }
    #[test]
    fn payment_checks_authenticity_age_and_units() {
        let key = "k".repeat(32);
        let raw = r#"{"eventId":"A1","project":"SL-001","invoice":"INV-002","amountPaise":11000,"currency":"INR","reference":"tx"}"#;
        let mut mac = Hmac::<Sha256>::new_from_slice(key.as_bytes()).unwrap();
        mac.update(format!("500.{raw}").as_bytes());
        let mut v = json!({"secret":key,"timestamp":"500","signature":hex::encode(mac.finalize().into_bytes()),"raw":raw});
        assert_eq!(payment(&v, 510).unwrap()["command"]["amount"], 11000);
        assert!(payment(&v, 801).is_err());
        v["raw"] = json!(raw.replace("11000", "12000"));
        assert!(payment(&v, 510).is_err());
    }
}
