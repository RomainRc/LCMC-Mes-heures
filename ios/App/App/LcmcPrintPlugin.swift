import Capacitor
import Foundation
import PDFKit
import UIKit

// Same JavaScript contract as Android: the existing report UI stays shared.
@objc(LcmcPrintPlugin)
public final class LcmcPrintPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LcmcPrintPlugin"
    public let jsName = "LcmcPrint"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "previewPage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sharePdf", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "printPdf", returnType: CAPPluginReturnPromise)
    ]

    private func pdfData(_ call: CAPPluginCall) -> Data? {
        guard let encoded = call.getString("data"), encoded.utf8.count <= 28_000_000,
              let data = Data(base64Encoded: encoded),
              let pdf = PDFDocument(data: data), pdf.pageCount > 0 else {
            call.reject("Le document PDF est invalide ou trop volumineux.")
            return nil
        }
        return data
    }

    @objc func previewPage(_ call: CAPPluginCall) {
        guard let data = pdfData(call) else { return }
        DispatchQueue.main.async {
            guard let pdf = PDFDocument(data: data) else {
                call.reject("Impossible de lire le PDF."); return
            }
            let index = call.getInt("page") ?? 0
            guard index >= 0, index < pdf.pageCount, let page = pdf.page(at: index) else {
                call.reject("Cette page n’existe pas."); return
            }
            let bounds = page.bounds(for: .mediaBox)
            guard bounds.width.isFinite, bounds.height.isFinite, bounds.width > 0, bounds.height > 0 else {
                call.reject("Le format de cette page est invalide."); return
            }
            let scale = 2000 / max(bounds.width, bounds.height)
            let size = CGSize(width: max(1, bounds.width * scale), height: max(1, bounds.height * scale))
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
                UIColor.white.setFill()
                context.fill(CGRect(origin: .zero, size: size))
                let thumbnail = page.thumbnail(of: size, for: .mediaBox)
                thumbnail.draw(in: CGRect(origin: .zero, size: size))
            }
            guard let png = image.pngData() else { call.reject("Impossible d’afficher cette page."); return }
            call.resolve(["pageCount": pdf.pageCount, "image": png.base64EncodedString()])
        }
    }

    @objc func sharePdf(_ call: CAPPluginCall) {
        guard let data = pdfData(call) else { return }
        DispatchQueue.main.async {
            guard let presenter = self.presenter() else { call.reject("Le partage est indisponible."); return }
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent("lcmc-pdf", isDirectory: true)
            let folder = directory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            // Keep a receiver's original file name without permitting a path outside the temporary folder.
            var name = URL(fileURLWithPath: call.getString("name") ?? "releve-heures.pdf").lastPathComponent
            if !name.lowercased().hasSuffix(".pdf") { name = "releve-heures.pdf" }
            do {
                self.removeExpiredShares(in: directory)
                try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
                let file = folder.appendingPathComponent(name)
                try data.write(to: file, options: .atomic)
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = presenter.view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
                sheet.popoverPresentationController?.permittedArrowDirections = []
                sheet.completionWithItemsHandler = { _, completed, _, error in
                    try? FileManager.default.removeItem(at: folder)
                    if let error = error { call.reject("Le partage a échoué.", nil, error) }
                    else { call.resolve(["completed": completed]) }
                }
                presenter.present(sheet, animated: true)
            } catch {
                try? FileManager.default.removeItem(at: folder)
                call.reject("Impossible de préparer le PDF à partager.", nil, error)
            }
        }
    }

    @objc func printPdf(_ call: CAPPluginCall) {
        guard let data = pdfData(call) else { return }
        DispatchQueue.main.async {
            guard UIPrintInteractionController.isPrintingAvailable, let presenter = self.presenter() else {
                call.reject("L’impression est indisponible sur cet appareil."); return
            }
            let printer = UIPrintInteractionController.shared
            let info = UIPrintInfo(dictionary: nil)
            info.jobName = call.getString("title") ?? "Relevé LCMC"
            info.outputType = .general
            printer.printInfo = info
            printer.printingItem = data
            let completion: UIPrintInteractionController.CompletionHandler = { _, completed, error in
                if let error = error { call.reject("L’impression a échoué.", nil, error) }
                else { call.resolve(["completed": completed]) }
            }
            let shown: Bool
            if UIDevice.current.userInterfaceIdiom == .pad {
                shown = printer.present(from: CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1), in: presenter.view, animated: true, completionHandler: completion)
            } else { shown = printer.present(animated: true, completionHandler: completion) }
            if !shown { call.reject("Impossible d’ouvrir l’impression.") }
        }
    }

    private func presenter() -> UIViewController? {
        var current = bridge?.viewController
        while let next = current?.presentedViewController { current = next }
        guard current?.viewIfLoaded?.window != nil else { return nil }
        return current
    }

    private func removeExpiredShares(in directory: URL) {
        guard let files = try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.contentModificationDateKey]) else { return }
        for file in files {
            if let values = try? file.resourceValues(forKeys: [.contentModificationDateKey]),
               let modified = values.contentModificationDate, modified < Date().addingTimeInterval(-86_400) {
                try? FileManager.default.removeItem(at: file)
            }
        }
    }
}
