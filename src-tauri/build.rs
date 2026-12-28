fn main() {
    println!(
        "cargo:rustc-env=EUCALY_TARGET={}",
        std::env::var("TARGET").unwrap()
    );
    tauri_build::build()
}
