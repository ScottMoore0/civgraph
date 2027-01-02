pub mod hash;
pub mod sitemap;
pub mod stable_order;
pub mod validate;

use clap::Subcommand;

#[derive(Subcommand)]
pub enum RecordsCommand {
    /// Rewrite stable_order sort keys (LIS anchors + GRID=512 + SHA-1 row_hash) in SQLite.
    StableOrder(stable_order::StableOrderArgs),
    /// Validate SQLite integrity, table checksums, and optional full parallel row_hash check.
    Validate(validate::ValidateArgs),
    /// Compute exact Browse record & list sitemap fingerprints (record-fingerprints.mjs parity).
    SitemapFingerprint(sitemap::SitemapFingerprintArgs),
}

pub fn run(command: RecordsCommand) -> Result<(), String> {
    match command {
        RecordsCommand::StableOrder(args) => stable_order::run(args),
        RecordsCommand::Validate(args) => validate::run(args),
        RecordsCommand::SitemapFingerprint(args) => sitemap::run(args),
    }
}
