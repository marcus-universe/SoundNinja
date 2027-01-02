//! How much memory is free, asked before work that takes a lot of it. The
//! system may end an app that takes more than there is.

/// Memory programs can still have without the system swapping, in bytes. 0
/// when the system does not tell.
pub fn free() -> u64 {
    let Ok(mut system) = sysinfo::System::new() else {
        return 0;
    };
    system.refresh_memory_specifics(sysinfo::MemoryRefreshKind::nothing().with_ram());
    system.available_memory()
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_system_tells_how_much_is_free() {
        assert!(super::free() > 1_000_000);
    }
}
