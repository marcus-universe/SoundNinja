//! The machine's IPv4 addresses on the local network, for the address the
//! settings show to connect a phone or Companion.
//!
//! Only IPv4 addresses another device can reach are listed (no loopback,
//! link-local, unspecified or multicast), with the one the system routes
//! through first.

use local_ip_address::{list_afinet_netifas, local_ip};
use serde::Serialize;
use std::net::IpAddr;

/// One address of the machine: the name of its network interface, the IPv4
/// address as text, and whether it is the one to suggest first (`primary`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalIpInfo {
    pub name: String,
    pub ip: String,
    pub primary: bool,
}

/// Whether another device could connect to this address: IPv4, and not
/// loopback, link-local (`169.254.x.x`), unspecified or multicast. IPv6 is
/// never listed.
pub(crate) fn is_usable_ipv4(ip: &IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            !v4.is_loopback() && !v4.is_link_local() && !v4.is_unspecified() && !v4.is_multicast()
        }
        IpAddr::V6(_) => false,
    }
}

/// Every usable address of the machine, the primary one first and the rest
/// ordered by address text. One entry is marked primary: the address the
/// system reports as its local one, or the first found when that one is not
/// in the list. Empty when the interfaces cannot be read or none qualifies.
pub fn list_local_ips() -> Vec<LocalIpInfo> {
    let primary = local_ip().ok().filter(is_usable_ipv4);
    let ifaces = list_afinet_netifas().unwrap_or_default();
    let mut out = Vec::new();
    for (name, ip) in ifaces {
        if !is_usable_ipv4(&ip) {
            continue;
        }
        let is_primary = primary.map(|p| p == ip).unwrap_or(false);
        out.push(LocalIpInfo {
            name,
            ip: ip.to_string(),
            primary: is_primary,
        });
    }
    if out.iter().all(|e| !e.primary) {
        if let Some(first) = out.first_mut() {
            first.primary = true;
        }
    }
    out.sort_by(|a, b| b.primary.cmp(&a.primary).then(a.ip.cmp(&b.ip)));
    out
}

#[cfg(test)]
mod tests {
    use super::is_usable_ipv4;
    use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

    #[test]
    fn is_usable_ipv4_rejects_loopback_and_link_local() {
        assert!(!is_usable_ipv4(&IpAddr::V4(Ipv4Addr::LOCALHOST)));
        assert!(!is_usable_ipv4(&IpAddr::V4(Ipv4Addr::new(169, 254, 1, 1))));
        assert!(!is_usable_ipv4(&IpAddr::V6(Ipv6Addr::LOCALHOST)));
    }

    #[test]
    fn is_usable_ipv4_accepts_rfc1918() {
        assert!(is_usable_ipv4(&IpAddr::V4(Ipv4Addr::new(192, 168, 1, 10))));
    }
}
