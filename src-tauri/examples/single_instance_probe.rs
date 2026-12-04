//! Windows smoke test. Uses a blank WebView, a separate app ID and no product services.
#[cfg(windows)]
#[path = "../src/tray.rs"]
mod tray;

#[cfg(windows)]
fn main() {
    use std::{process::Command, thread, time::Duration};

    fn wait(mut ready: impl FnMut() -> bool) -> bool {
        (0..100).any(|_| {
            thread::sleep(Duration::from_millis(100));
            ready()
        })
    }

    let mut context = tauri::generate_context!();
    context.config_mut().identifier = "app.orivane.atlas.instance-probe".into();
    context.config_mut().app.windows.clear();
    let builder =
        tauri::Builder::default()
            .plugin(tray::single_instance())
            .setup(|app| {
                // A duplicate reaching setup means it could create a second tray and workspace.
                if std::env::args().any(|arg| arg == "--secondary") {
                    std::process::exit(2);
                }
                let window = tauri::WebviewWindowBuilder::new(
                    app,
                    "main",
                    tauri::WebviewUrl::External("about:blank".parse()?),
                )
                .title("Orivane single-instance test")
                .build()?;
                tray::setup(app)?;
                let handle = app.handle().clone();
                thread::spawn(move || {
                    let test = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                        for state in ["visible", "minimized", "tray"] {
                            match state {
                                "minimized" => window.minimize().unwrap(),
                                "tray" => window.close().unwrap(),
                                _ => (),
                            }
                            assert!(
                                wait(|| match state {
                                    "minimized" => window.is_minimized().unwrap(),
                                    "tray" => !window.is_visible().unwrap(),
                                    _ => window.is_visible().unwrap(),
                                }),
                                "could not enter {state}"
                            );
                            let mut child = Command::new(std::env::current_exe().unwrap())
                                .arg("--secondary")
                                .spawn()
                                .unwrap();
                            assert!(
                                wait(|| child.try_wait().unwrap().is_some()),
                                "duplicate did not exit"
                            );
                            assert!(child.wait().unwrap().success(), "duplicate reached setup");
                            assert!(
                                wait(|| window.is_visible().unwrap()
                                    && !window.is_minimized().unwrap()),
                                "original window not restored from {state}"
                            );
                            println!("PASS {state}");
                        }
                    }));
                    handle.exit(i32::from(test.is_err()));
                });
                Ok(())
            });
    tray::run(builder, context).expect("run isolated single-instance test");
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Windows only");
}
