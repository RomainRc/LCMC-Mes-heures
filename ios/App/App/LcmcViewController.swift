import Capacitor
import UIKit

final class LcmcViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(LcmcPrintPlugin())
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(red: 0.953, green: 0.918, blue: 0.843, alpha: 1)
    }
    override var preferredStatusBarStyle: UIStatusBarStyle { .darkContent }
}
