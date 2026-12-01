// Windows 릴리즈 빌드에서 콘솔 창이 뜨지 않게 한다. 지우지 말 것.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    siwon_billing_lib::run()
}
