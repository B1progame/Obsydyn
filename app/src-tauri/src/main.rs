#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // the background recorder and its game scan run without a window: handled before Tauri and any web view start
    let args: Vec<String> = std::env::args().collect();
    obsydyn_app_lib::recorder::adopt_args(&args);
    if args.iter().any(|a| a == "--record") { std::process::exit(obsydyn_app_lib::recorder::record_main()) }
    if args.iter().any(|a| a == "--record-scan") { std::process::exit(obsydyn_app_lib::recorder::scan_main()) }
    if args.iter().any(|a| a == "--record-stop") { obsydyn_app_lib::recorder::stop_running(); return }
    obsydyn_app_lib::run()
}
