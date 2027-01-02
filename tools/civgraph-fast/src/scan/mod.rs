pub mod fgb;
pub mod places;
pub mod semantic_graph;
pub mod source_cache;
pub mod tiles;

use clap::Subcommand;

#[derive(Subcommand)]
pub enum ScanCommand {
    /// Scan tracked/built text files for local drive paths or folders (public-record-places parity).
    Places(places::PlacesArgs),
    /// Inspect FlatGeobuf files in parallel to verify promoteId population (vector-promote-id parity).
    FgbPromoteId(fgb::FgbPromoteIdArgs),
    /// Verify local source-cache files against recorded R2 ETags & SHA-256 differences.
    SourceCache(source_cache::SourceCacheArgs),
    /// Verify tile source files against recorded tilePackage.sourceSha256 hashes.
    Tiles(tiles::TilesArgs),
    /// Validate the semantic graph shards, lookup indexes, and browse coverage (check:graph parity).
    SemanticGraph(semantic_graph::SemanticGraphArgs),
}

pub fn run(command: ScanCommand) -> Result<(), String> {
    match command {
        ScanCommand::Places(args) => places::run(args),
        ScanCommand::FgbPromoteId(args) => fgb::run(args),
        ScanCommand::SourceCache(args) => source_cache::run(args),
        ScanCommand::Tiles(args) => tiles::run(args),
        ScanCommand::SemanticGraph(args) => semantic_graph::run(args),
    }
}
