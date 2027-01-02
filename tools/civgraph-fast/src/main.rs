mod graph;
mod records;
mod scan;

use clap::{Parser, Subcommand};
use serde::Serialize;

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Parser)]
#[command(
    name = "civgraph-fast",
    version = VERSION,
    about = "Offline native Rust accelerator for Civgraph scan, SQLite records, and semantic graph pipelines"
)]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Report binary version, thread count, and SQLite engine version as JSON.
    Health,
    /// Multi-threaded repo, FlatGeobuf, source-cache, and tile validators.
    Scan {
        #[command(subcommand)]
        command: scan::ScanCommand,
    },
    /// Schema-driven SQLite records crunchers (stable-order, validate, sitemap-fingerprint).
    Records {
        #[command(subcommand)]
        command: records::RecordsCommand,
    },
    /// Parallel semantic graph builder writing directly to SQLite.
    GraphBuild(graph::GraphBuildArgs),
}

#[derive(Serialize)]
struct HealthOutput {
    ok: bool,
    name: &'static str,
    version: &'static str,
    threads: usize,
    sqlite_version: &'static str,
}

fn main() {
    let cli = Cli::parse();
    let result = match cli.command {
        Commands::Health => {
            let out = HealthOutput {
                ok: true,
                name: "civgraph-fast",
                version: VERSION,
                threads: rayon::current_num_threads(),
                sqlite_version: rusqlite::version(),
            };
            serde_json::to_string(&out)
                .map(|s| {
                    println!("{s}");
                })
                .map_err(|e| e.to_string())
        }
        Commands::Scan { command } => scan::run(command),
        Commands::Records { command } => records::run(command),
        Commands::GraphBuild(args) => graph::run(args),
    };

    if let Err(err) = result {
        eprintln!("civgraph-fast error: {err}");
        std::process::exit(1);
    }
}
