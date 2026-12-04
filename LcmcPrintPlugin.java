package fr.lcmc.mesheures;

import android.content.Context;
import android.content.ClipData;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.net.Uri;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "LcmcPrint")
public class LcmcPrintPlugin extends Plugin {
    private File temporaryPdf(PluginCall call, File directory) throws IOException {
        byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
        File file = File.createTempFile("releve-", ".pdf", directory);
        try (FileOutputStream stream = new FileOutputStream(file)) {
            stream.write(data);
        } catch (IOException error) {
            file.delete();
            throw error;
        }
        return file;
    }

    @PluginMethod
    public void previewPage(PluginCall call) {
        File file = null;
        try {
            file = temporaryPdf(call, getContext().getCacheDir());
            try (PdfRenderer pdf = open(file);
                 PdfRenderer.Page page = pdf.openPage(call.getInt("page", 0))) {
                float scale = 2000f / Math.max(page.getWidth(), page.getHeight());
                Bitmap bitmap = Bitmap.createBitmap(Math.max(1, Math.round(page.getWidth() * scale)),
                    Math.max(1, Math.round(page.getHeight() * scale)), Bitmap.Config.ARGB_8888);
                try {
                    bitmap.eraseColor(Color.WHITE);
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    ByteArrayOutputStream image = new ByteArrayOutputStream();
                    if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, image)) throw new IOException("Rendu impossible");
                    JSObject result = new JSObject();
                    result.put("pageCount", pdf.getPageCount());
                    result.put("image", Base64.encodeToString(image.toByteArray(), Base64.NO_WRAP));
                    call.resolve(result);
                } finally { bitmap.recycle(); }
            }
        } catch (Exception error) { call.reject("Impossible d’afficher cette page du PDF", error); }
        finally { if (file != null) file.delete(); }
    }

    @PluginMethod
    public void sharePdf(PluginCall call) {
        try {
            File dir = new File(getContext().getCacheDir(), "releves-partages");
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Dossier temporaire indisponible");
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) {
                if (f.lastModified() < System.currentTimeMillis() - 86400000L) f.delete();
            }
            File file = temporaryPdf(call, dir);
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider",
                file, call.getString("name", "releve-heures.pdf"));
            Intent send = new Intent(Intent.ACTION_SEND).setType("application/pdf");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.setClipData(ClipData.newRawUri("PDF", uri));
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().runOnUiThread(() -> {
                try {
                    getActivity().startActivity(Intent.createChooser(send, "Partager le PDF"));
                    call.resolve();
                } catch (RuntimeException error) { file.delete(); call.reject("Partage indisponible", error); }
            });
        } catch (Exception error) { call.reject("Impossible de préparer le PDF à partager", error); }
    }

    @PluginMethod
    public void printPdf(PluginCall call) {
        final String title = call.getString("title", "Relevé client");
        File prepared = null;
        try {
            prepared = temporaryPdf(call, getContext().getCacheDir());
            final File source = prepared;
            final int count;
            try (PdfRenderer pdf = open(source)) { count = pdf.getPageCount(); }
            getActivity().runOnUiThread(() -> {
                try {
                    PrintManager manager = (PrintManager)getActivity().getSystemService(Context.PRINT_SERVICE);
                    PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                    manager.print(title, new ReportAdapter(source, title, count), attrs);
                    call.resolve();
                } catch (Exception error) { source.delete(); call.reject("Impression Android indisponible", error); }
            });
        } catch (Exception error) {
            if (prepared != null) prepared.delete();
            call.reject("Le relevé ne peut pas être ouvert pour impression", error);
        }
    }

    private static PdfRenderer open(File file) throws IOException {
        ParcelFileDescriptor fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        try { return new PdfRenderer(fd); } catch (IOException | RuntimeException error) { fd.close(); throw error; }
    }

    private static class ReportAdapter extends PrintDocumentAdapter {
        final File source;
        final PrintDocumentInfo info;
        final int count;
        final ExecutorService worker = Executors.newSingleThreadExecutor();
        ReportAdapter(File source, String title, int count) {
            this.source = source; this.count = count;
            info = new PrintDocumentInfo.Builder(title + ".pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(count).build();
        }
        @Override public void onLayout(PrintAttributes oldAttrs, PrintAttributes attrs, CancellationSignal cancel, LayoutResultCallback result, Bundle extras) {
            if (cancel.isCanceled()) result.onLayoutCancelled(); else result.onLayoutFinished(info, false);
        }
        @Override public void onWrite(PageRange[] requested, ParcelFileDescriptor destination, CancellationSignal cancel, WriteResultCallback result) {
            worker.execute(() -> {
                try (FileOutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                    ArrayList<Integer> selected = new ArrayList<>();
                    for (int i = 0; i < count; i++) for (PageRange range : requested) {
                        if (range.getStart() <= i && i <= range.getEnd()) { selected.add(i); break; }
                    }
                    if (cancel.isCanceled()) { result.onWriteCancelled(); return; }
                    if (selected.size() == count) {
                        try (FileInputStream in = new FileInputStream(source)) {
                            byte[] buffer = new byte[16384]; int read;
                            while (!cancel.isCanceled() && (read = in.read(buffer)) != -1) out.write(buffer, 0, read);
                        }
                    } else if (!selected.isEmpty()) {
                        PdfDocument subset = new PdfDocument();
                        try (PdfRenderer pdf = open(source)) {
                            for (int index : selected) {
                                if (cancel.isCanceled()) { result.onWriteCancelled(); return; }
                                try (PdfRenderer.Page page = pdf.openPage(index)) {
                                    int w = page.getWidth(), h = page.getHeight();
                                    Bitmap bitmap = Bitmap.createBitmap(w * 2, h * 2, Bitmap.Config.ARGB_8888);
                                    try {
                                        bitmap.eraseColor(Color.WHITE);
                                        page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
                                        PdfDocument.Page output = subset.startPage(new PdfDocument.PageInfo.Builder(w, h, index + 1).create());
                                        output.getCanvas().drawBitmap(bitmap, null, new RectF(0, 0, w, h), null);
                                        subset.finishPage(output);
                                    } finally { bitmap.recycle(); }
                                }
                            }
                            subset.writeTo(out);
                        } finally { subset.close(); }
                    }
                    out.flush();
                    if (cancel.isCanceled()) { result.onWriteCancelled(); return; }
                    if (selected.isEmpty()) { result.onWriteFailed("Aucune page sélectionnée"); return; }
                    ArrayList<PageRange> ranges = new ArrayList<>();
                    for (int i : selected) {
                        int last = ranges.size() - 1;
                        if (last >= 0 && ranges.get(last).getEnd() + 1 == i) ranges.set(last, new PageRange(ranges.get(last).getStart(), i));
                        else ranges.add(new PageRange(i, i));
                    }
                    result.onWriteFinished(ranges.toArray(new PageRange[0]));
                } catch (Exception error) { if (cancel.isCanceled()) result.onWriteCancelled(); else result.onWriteFailed("Écriture du relevé impossible"); }
            });
        }
        @Override public void onFinish() { worker.execute(source::delete); worker.shutdown(); }
    }
}
