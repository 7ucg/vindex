// Desktop-Einstiegspunkt; auf Android ist der Einstieg die lib (mobile_entry_point).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    vindex_mobile_app_lib::run()
}
