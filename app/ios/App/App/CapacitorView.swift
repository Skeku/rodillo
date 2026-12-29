import SwiftUI
import Capacitor

/// Thermal state of the iPad, for the performance trial.
@objc(ThermalPlugin)
class ThermalPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ThermalPlugin"
    let jsName = "Thermal"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "awake", returnType: CAPPluginReturnPromise)
    ]

    @objc func state(_ call: CAPPluginCall) {
        let value: String
        switch ProcessInfo.processInfo.thermalState {
        case .nominal: value = "nominal"
        case .fair: value = "fair"
        case .serious: value = "serious"
        case .critical: value = "critical"
        @unknown default: value = "unknown"
        }
        call.resolve(["value": value])
    }

    /// Prevents the screen from turning itself off, or lets it.
    @objc func awake(_ call: CAPPluginCall) {
        let yes = call.getBool("yes") ?? true
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = yes
            call.resolve()
        }
    }
}

class BridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ThermalPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        BridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
