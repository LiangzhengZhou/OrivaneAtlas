mod notifications;
mod session_store;
mod transport;
#[cfg(windows)]
mod tray;
mod update;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tray::single_instance());
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("atlas-update")
            .setup(|app, api| {
                use tauri::Manager;
                let handle =
                    api.register_android_plugin("app.orivane.atlas", "AtlasUpdatePlugin")?;
                app.manage(update::AndroidUpdater(handle));
                Ok(())
            })
            .build(),
    );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("atlas-session")
            .setup(|app, api| {
                use tauri::Manager;
                let handle =
                    api.register_android_plugin("app.orivane.atlas", "AtlasSessionPlugin")?;
                app.manage(transport::Transport::with_vault(
                    session_store::AndroidVault(handle),
                ));
                Ok(())
            })
            .build(),
    );
    #[cfg(target_os = "android")]
    let builder = builder.plugin(
        tauri::plugin::Builder::<tauri::Wry>::new("atlas-notifications")
            .setup(|app, api| {
                use tauri::Manager;
                let handle =
                    api.register_android_plugin("app.orivane.atlas", "AtlasNotificationPlugin")?;
                app.manage(notifications::AndroidNotifications(handle));
                Ok(())
            })
            .build(),
    );
    let builder = builder
        .setup(|app| {
            #[cfg(windows)]
            {
                use tauri::Manager;
                let path = app.path().app_local_data_dir()?.join("session.dpapi");
                app.manage(transport::Transport::with_vault(
                    session_store::WindowsVault(path),
                ));
                match notifications::start_activation(app.handle().clone()) {
                    Ok(registration) => { app.manage(registration); }
                    Err(_) => eprintln!("Notification activation unavailable"),
                }
                // If Explorer/tray creation fails, retain ordinary close behaviour.
                if tray::setup(app).is_err() {
                    eprintln!("System tray unavailable");
                }
            }
            #[cfg(not(any(windows, target_os = "android")))]
            {
                use tauri::Manager;
                app.manage(transport::Transport::default());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            notifications::notification_permission,
            notifications::notification_request_permission,
            notifications::notification_reconcile,
            notifications::notification_cancel,
            notifications::notification_present,
            notifications::notification_take_route,
            update::check_app_update,
            update::install_app_update,
            transport::configure_server,
            transport::saved_accounts,
            transport::select_account,
            transport::forget_account,
            transport::detach_account,
            transport::server_request,
            transport::server_upload_chunk,
            transport::file_preview_lease,
            transport::server_download_file
        ]);
    let context = tauri::generate_context!();
    #[cfg(windows)]
    let result = tray::run(builder, context);
    #[cfg(not(windows))]
    let result = builder.run(context);
    result.expect("failed to run Orivane Atlas");
}
