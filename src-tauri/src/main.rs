// Windows GUI subsystem prevents a separate console window from appearing.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    klever_lib::run();
}
