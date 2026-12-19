package dev.dumpapp.mobile;

import android.app.Dialog;
import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.util.Size;
import android.view.*;
import android.widget.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONArray;

final class PhotoPicker extends Dialog {
    private final MainActivity host;
    private final SharedPreferences history;
    private final Uri tree;
    private final ExecutorService workers = Executors.newFixedThreadPool(3);
    private final List<Photo> photos = new ArrayList<>(), visible = new ArrayList<>();
    private final Set<Photo> selected = new LinkedHashSet<>();
    private final GridView grid;
    private final CheckBox includeSent;
    private final Button attach;
    private final TextView status;
    private final int edge;

    private static final class Photo {
        Uri uri;
        String name, key;
        long modified;
        boolean sent;
    }

    PhotoPicker(MainActivity activity, SharedPreferences prefs, Uri folder) {
        super(activity, android.R.style.Theme_Material_NoActionBar);
        host = activity;
        history = prefs;
        tree = folder;
        edge = activity.getResources().getDisplayMetrics().widthPixels / 3;
        LinearLayout root = new LinearLayout(getContext());
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(0xff091522);
        LinearLayout actions = new LinearLayout(getContext());
        root.addView(actions);
        button(actions, "フォルダ変更", v -> { dismiss(); host.chooseFolder(); });
        button(actions, "標準の写真選択", v -> {
            dismiss();
            host.openFiles(new Intent(Intent.ACTION_GET_CONTENT).setType("image/*")
                    .addCategory(Intent.CATEGORY_OPENABLE), true);
        });
        includeSent = new CheckBox(getContext());
        includeSent.setText("送信済みも表示");
        includeSent.setEnabled(false);
        includeSent.setOnCheckedChangeListener((v, checked) -> refresh());
        root.addView(includeSent);
        status = new TextView(getContext());
        status.setText("写真を読み込み中…");
        status.setPadding(24, 12, 24, 20);
        root.addView(status);
        grid = new GridView(getContext());
        grid.setNumColumns(3);
        grid.setHorizontalSpacing(5);
        grid.setVerticalSpacing(5);
        grid.setAdapter(new Thumbnails());
        grid.setOnItemClickListener((parent, view, position, id) -> {
            Photo photo = visible.get(position);
            if (!selected.remove(photo)) {
                if (selected.size() >= 6) { host.toast("写真は最大6枚までです"); return; }
                selected.add(photo);
            }
            label((FrameLayout)view, photo);
            updateButton();
        });
        root.addView(grid, new LinearLayout.LayoutParams(-1, 0, 1));
        LinearLayout bottom = new LinearLayout(getContext());
        root.addView(bottom);
        button(bottom, "キャンセル", v -> cancel());
        attach = button(bottom, "追加", v -> {
            Uri[] files = new Uri[selected.size()];
            JSONArray ids = new JSONArray();
            int i = 0;
            for (Photo photo : selected) { files[i++] = photo.uri; ids.put(photo.key); }
            dismiss();
            host.selected(files, ids);
        });
        updateButton();
        setContentView(root);
        setOnCancelListener(d -> host.complete(null));
        setOnDismissListener(d -> workers.shutdownNow());
        setOnShowListener(d -> workers.execute(this::load));
    }

    private Button button(LinearLayout row, String text, View.OnClickListener listener) {
        Button button = new Button(getContext());
        button.setText(text);
        button.setOnClickListener(listener);
        row.addView(button, new LinearLayout.LayoutParams(0, -2, 1));
        return button;
    }

    private void load() {
        String folder = DocumentsContract.getTreeDocumentId(tree);
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, folder);
        String[] columns = { Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE, Document.COLUMN_LAST_MODIFIED, Document.COLUMN_SIZE };
        try (Cursor cursor = host.getContentResolver().query(children, columns, null, null, null)) {
            if (cursor == null) throw new IllegalStateException();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            while (cursor.moveToNext()) {
                if (Thread.currentThread().isInterrupted()) return;
                String mime = cursor.getString(2);
                if (mime == null || !mime.startsWith("image/")) continue;
                Photo photo = new Photo();
                photo.uri = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0));
                photo.name = cursor.getString(1);
                photo.modified = cursor.getLong(3);
                String fingerprint = photo.uri + "|" + photo.modified + "|" + cursor.getLong(4);
                byte[] bytes = digest.digest(fingerprint.getBytes(StandardCharsets.UTF_8));
                photo.key = String.format(Locale.ROOT, "%064x", new java.math.BigInteger(1, bytes));
                photo.sent = history.getBoolean(photo.key, false);
                photos.add(photo);
            }
            photos.sort((a, b) -> Long.compare(b.modified, a.modified));
            host.runOnUiThread(() -> {
                if (!isShowing()) return;
                includeSent.setEnabled(true);
                refresh();
            });
        } catch (Exception e) {
            host.runOnUiThread(() -> status.setText("読み込めません。「フォルダ変更」で選び直してください。"));
        }
    }

    private void refresh() {
        visible.clear();
        int sent = 0;
        for (Photo photo : photos) {
            if (photo.sent) sent++;
            if (!photo.sent || includeSent.isChecked()) visible.add(photo);
        }
        selected.retainAll(visible);
        updateButton();
        ((BaseAdapter)grid.getAdapter()).notifyDataSetChanged();
        String name = DocumentsContract.getTreeDocumentId(tree);
        name = name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf(':')) + 1);
        status.setText(name + "　" + (photos.isEmpty() ? "直下に写真がありません" :
                "未送信 " + (photos.size() - sent) + "枚 ・ 送信済み " + sent + "枚"));
    }

    private void updateButton() {
        attach.setEnabled(!selected.isEmpty());
        attach.setText("追加 (" + selected.size() + "/6)");
    }

    private void label(FrameLayout cell, Photo photo) {
        boolean checked = selected.contains(photo);
        TextView caption = (TextView)cell.getChildAt(1);
        caption.setText((checked ? "✓ " : "") + (photo.sent ? "送信済み " : "") + photo.name);
        caption.setBackgroundColor(checked ? 0xff007487 : 0x99000000);
        cell.setSelected(checked);
    }

    private final class Thumbnails extends BaseAdapter {
        public int getCount() { return visible.size(); }
        public Photo getItem(int i) { return visible.get(i); }
        public long getItemId(int i) { return i; }
        public View getView(int position, View recycled, ViewGroup parent) {
            FrameLayout cell = (FrameLayout)recycled;
            if (cell == null) {
                cell = new FrameLayout(getContext());
                cell.setLayoutParams(new AbsListView.LayoutParams(-1, edge));
                ImageView image = new ImageView(getContext());
                image.setScaleType(ImageView.ScaleType.CENTER_CROP);
                cell.addView(image, -1, -1);
                TextView caption = new TextView(getContext());
                caption.setSingleLine();
                caption.setTextColor(Color.WHITE);
                caption.setPadding(8, 6, 8, 6);
                cell.addView(caption, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
            }
            Photo photo = getItem(position);
            label(cell, photo);
            ImageView image = (ImageView)cell.getChildAt(0);
            if (cell.getTag() instanceof Future<?>) ((Future<?>)cell.getTag()).cancel(false);
            image.setTag(photo);
            image.setImageResource(android.R.drawable.ic_menu_gallery);
            if (!workers.isShutdown()) cell.setTag(workers.submit(() -> {
                try {
                    Bitmap thumb = host.getContentResolver().loadThumbnail(photo.uri, new Size(edge, edge), null);
                    image.post(() -> {
                        if (image.getTag() == photo) image.setImageBitmap(thumb);
                    });
                } catch (Exception ignored) { /* Filename remains available for selection. */ }
            }));
            return cell;
        }
    }
}
