use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager,
};

// Plugin 2.4 publishes its instance mutex before creating its receiver window.
// Serialize build (which initializes plugins) so simultaneous cold launches
// cannot miss the receiver and both proceed to application setup.
pub fn run(
    builder: tauri::Builder<tauri::Wry>,
    context: tauri::Context<tauri::Wry>,
) -> tauri::Result<()> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::{WAIT_ABANDONED, WAIT_OBJECT_0, WAIT_TIMEOUT},
        System::Threading::{CreateMutexW, ReleaseMutex, WaitForSingleObject},
    };

    let app = {
        let name: Vec<u16> = format!("Local\\{}-startup\0", context.config().identifier)
            .encode_utf16()
            .collect();
        // The handle stays alive through the wait and release on this thread.
        let raw = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
        if raw.is_null() {
            return Err(std::io::Error::last_os_error().into());
        }
        let _handle = unsafe { OwnedHandle::from_raw_handle(raw) };
        match unsafe { WaitForSingleObject(raw, 30_000) } {
            // A duplicate exits inside plugin setup. Windows then abandons the
            // startup mutex and transfers ownership to the next waiter.
            WAIT_OBJECT_0 | WAIT_ABANDONED => (),
            WAIT_TIMEOUT => return Err(std::io::Error::from(std::io::ErrorKind::TimedOut).into()),
            _ => return Err(std::io::Error::last_os_error().into()),
        }
        let result = builder.build(context);
        unsafe { ReleaseMutex(raw) };
        result?
    };
    app.run(|_, _| {});
    Ok(())
}

pub fn single_instance() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_single_instance::init(|app, _args, _cwd| open(app))
}

fn open(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "open", "打开 / Open", true, None::<&str>)?;
    let exit = MenuItem::with_id(app, "exit", "退出 / Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &exit])?;
    let mut tray = TrayIconBuilder::with_id("atlas-tray")
        .tooltip("Orivane Atlas")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => open(app),
            "exit" => app.exit(0),
            _ => (),
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                open(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    if let Some(window) = app.get_webview_window("main") {
        let handle = window.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if handle.hide().is_ok() {
                    api.prevent_close();
                }
            }
        });
    }
    Ok(())
}
