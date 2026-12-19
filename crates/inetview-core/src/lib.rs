pub mod layout;
pub mod netlist;
pub mod report;
pub mod search;
pub mod symbols;
pub mod view;
pub mod yosys;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum InetviewError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("Failed to parse Yosys JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Empty design: no modules found in Yosys JSON")]
    EmptyDesign,
    #[error("Module not found: {0}")]
    ModuleNotFound(String),
    #[error("Cell not found: {0}")]
    CellNotFound(String),
    #[error("Net not found: {0}")]
    NetNotFound(String),
    #[error("Invalid hierarchy path: {0}")]
    InvalidPath(String),
}

pub type Result<T> = std::result::Result<T, InetviewError>;
