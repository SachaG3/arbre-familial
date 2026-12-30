#![recursion_limit = "256"]

pub mod acces;
mod app;
pub mod config;
mod console;
pub mod dates;
pub mod fichiers;
pub mod gedcom;
pub mod http;
pub mod import;
pub mod jetons;
pub mod lecture;
pub mod mcp;
pub mod operations;
pub mod routes;
pub mod testing;

pub use app::{configure, create};
