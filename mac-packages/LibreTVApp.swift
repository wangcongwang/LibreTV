import Cocoa
import WebKit

private let defaultServerUrl = "__DEFAULT_URL__"
private let cloudPassword = "__PASSWORD__"

class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var splashView: NSView!

    func applicationDidFinishLaunching(_ notification: Notification) {
        setupMenus()

        let contentRect = NSRect(x: 0, y: 0, width: 1200, height: 800)
        window = NSWindow(
            contentRect: contentRect,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "MY TV"
        window.minSize = NSSize(width: 800, height: 560)
        window.backgroundColor = NSColor(calibratedRed: 11/255.0, green: 16/255.0, blue: 26/255.0, alpha: 1.0)
        window.center()
        window.setFrameAutosaveName("LibreTVMainWindow")
        window.collectionBehavior = [.fullScreenPrimary]

        let root = NSView(frame: contentRect)
        root.autoresizingMask = [.width, .height]

        let config = WKWebViewConfiguration()
        config.allowsAirPlayForMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.preferences.setValue(true, forKey: "fullScreenEnabled")
        if #available(macOS 12.3, *) {
            config.preferences.isElementFullscreenEnabled = true
        }

        webView = WKWebView(frame: contentRect, configuration: config)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        root.addSubview(webView)

        splashView = makeSplashView(frame: contentRect)
        root.addSubview(splashView)

        window.contentView = root
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        loginAndLoad(baseUrl: defaultServerUrl)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            self?.hideSplash()
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            window.makeKeyAndOrderFront(nil)
        }
        return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return false
    }

    private func makeSplashView(frame: NSRect) -> NSView {
        let view = NSView(frame: frame)
        view.autoresizingMask = [.width, .height]
        view.wantsLayer = true
        view.layer?.backgroundColor = NSColor(calibratedRed: 11/255.0, green: 16/255.0, blue: 26/255.0, alpha: 1.0).cgColor

        if let bgPath = Bundle.main.path(forResource: "splash_bg", ofType: "jpg"),
           let bgImg = NSImage(contentsOfFile: bgPath) {
            let bgView = NSImageView(frame: frame)
            bgView.autoresizingMask = [.width, .height]
            bgView.imageScaling = .scaleAxesIndependently
            bgView.image = bgImg
            view.addSubview(bgView)

            let blur = NSVisualEffectView(frame: frame)
            blur.autoresizingMask = [.width, .height]
            blur.material = .hudWindow
            blur.blendingMode = .withinWindow
            blur.state = .active
            view.addSubview(blur)
        }

        let dim = NSView(frame: frame)
        dim.autoresizingMask = [.width, .height]
        dim.wantsLayer = true
        dim.layer?.backgroundColor = NSColor(calibratedRed: 11/255.0, green: 16/255.0, blue: 26/255.0, alpha: 0.35).cgColor
        view.addSubview(dim)

        let stack = NSStackView()
        stack.orientation = .vertical
        stack.alignment = .centerX
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false

        let logoView = NSImageView()
        logoView.image = NSApp.applicationIconImage
        logoView.imageScaling = .scaleProportionallyUpOrDown
        logoView.translatesAutoresizingMaskIntoConstraints = false
        logoView.widthAnchor.constraint(equalToConstant: 88).isActive = true
        logoView.heightAnchor.constraint(equalToConstant: 88).isActive = true

        let spinner = NSProgressIndicator()
        spinner.style = .spinning
        spinner.controlSize = .regular
        spinner.startAnimation(nil)

        let tipLabel = NSTextField(labelWithString: "正在连接...")
        tipLabel.font = NSFont.systemFont(ofSize: 13)
        tipLabel.textColor = NSColor(calibratedRed: 208/255.0, green: 220/255.0, blue: 235/255.0, alpha: 1.0)

        stack.addArrangedSubview(logoView)
        stack.addArrangedSubview(spinner)
        stack.addArrangedSubview(tipLabel)

        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
        ])
        return view
    }

    private func hideSplash() {
        guard !splashView.isHidden else { return }
        NSAnimationContext.runAnimationGroup({ ctx in
            ctx.duration = 0.2
            splashView.animator().alphaValue = 0
        }, completionHandler: {
            self.splashView.isHidden = true
        })
    }

    private func loginAndLoad(baseUrl: String) {
        guard let url = URL(string: baseUrl) else { return }
        let endpointStr = baseUrl.hasSuffix("/") ? "\(baseUrl)api/auth" : "\(baseUrl)/api/auth"
        guard let endpoint = URL(string: endpointStr) else {
            webView.load(URLRequest(url: url))
            return
        }

        var req = URLRequest(url: endpoint)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.timeoutInterval = 1.8
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["password": cloudPassword])

        URLSession.shared.dataTask(with: req) { [weak self] _, response, _ in
            if let http = response as? HTTPURLResponse,
               let fields = http.allHeaderFields as? [String: String],
               let respUrl = http.url {
                let cookies = HTTPCookie.cookies(withResponseHeaderFields: fields, for: respUrl)
                DispatchQueue.main.async {
                    let store = self?.webView.configuration.websiteDataStore.httpCookieStore
                    let group = DispatchGroup()
                    for cookie in cookies {
                        group.enter()
                        store?.setCookie(cookie) { group.leave() }
                    }
                    group.notify(queue: .main) {
                        self?.webView.load(URLRequest(url: url))
                    }
                }
                return
            }
            DispatchQueue.main.async {
                self?.webView.load(URLRequest(url: url))
            }
        }.resume()
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        hideSplash()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        hideSplash()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        hideSplash()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        hideSplash()
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if navigationAction.targetFrame == nil {
            webView.load(navigationAction.request)
        }
        return nil
    }

    @objc private func reloadPage() {
        webView.reload()
    }

    @objc private func goBackPage() {
        if webView.canGoBack {
            webView.goBack()
        }
    }

    private func setupMenus() {
        let mainMenu = NSMenu()
        NSApp.mainMenu = mainMenu

        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenuItem.submenu = appMenu
        appMenu.addItem(withTitle: "退出 MY TV", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")

        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "编辑")
        editMenuItem.submenu = editMenu
        editMenu.addItem(withTitle: "撤销", action: Selector(("undo:")), keyEquivalent: "z")
        editMenu.addItem(withTitle: "重做", action: Selector(("redo:")), keyEquivalent: "Z")
        editMenu.addItem(NSMenuItem.separator())
        editMenu.addItem(withTitle: "剪切", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "拷贝", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "粘贴", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "全选", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")

        let viewMenuItem = NSMenuItem()
        mainMenu.addItem(viewMenuItem)
        let viewMenu = NSMenu(title: "视图")
        viewMenuItem.submenu = viewMenu
        viewMenu.addItem(withTitle: "返回上一页", action: #selector(goBackPage), keyEquivalent: "[")
        viewMenu.addItem(withTitle: "重新加载", action: #selector(reloadPage), keyEquivalent: "r")
        viewMenu.addItem(NSMenuItem.separator())
        viewMenu.addItem(withTitle: "进入/退出全屏", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")

        let windowMenuItem = NSMenuItem()
        mainMenu.addItem(windowMenuItem)
        let windowMenu = NSMenu(title: "窗口")
        windowMenuItem.submenu = windowMenu
        windowMenu.addItem(withTitle: "最小化", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windowMenu.addItem(withTitle: "关闭窗口", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.regular)
let delegate = AppDelegate()
app.delegate = delegate
app.run()
