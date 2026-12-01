package studio.imagelab.bridge;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.SharedPreferences;
import android.os.Environment;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.nio.file.Files;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public class JournalArtworkRemovalTest {
    private Context context;
    private MediaFiles media;
    private Journal journal;

    @Before public void setUp() {
        context = RuntimeEnvironment.getApplication();
        media = new MediaFiles(context);
        journal = new Journal(context, media);
        assertTrue(journal.p.edit().clear().commit());
    }

    @Test public void exactIdsDeduplicateAndAreIdempotentAfterReopening() throws Exception {
        File first = original(1), second = original(2), sibling = original(3), arrival = original(4);
        File firstThumb = thumb(first);
        JSONArray history = rows(artwork(1, first), 17, artwork(3, sibling), artwork(2, second),
                JSONObject.NULL, artwork(1, first));
        saveArt(history);
        // Validate the whole request before mutating either the ledger or its files.
        assertThrows(IllegalArgumentException.class, () -> journal.removeWorks(rows(id(1), "bad-id")));
        assertEquals(history.toString(), journal.list().toString());
        assertTrue(first.isFile());

        JSONArray frozen = rows(id(2), id(99), id(1), id(2));
        assertEquals(rows(id(2), id(1)).toString(), journal.removeWorks(frozen).toString());
        assertFalse(first.isFile());
        assertFalse(firstThumb.isFile());
        assertFalse(second.isFile());
        assertTrue(sibling.isFile());
        assertEquals(rows(17, artwork(3, sibling), JSONObject.NULL).toString(), journal.list().toString());

        Journal reopened = new Journal(context, new MediaFiles(context));
        assertNull(reopened.artwork(id(1)));
        assertNull(reopened.artwork(id(2)));
        assertNotNull(reopened.artwork(id(3)));
        assertTrue(reopened.p.edit().putString("art", reopened.list().put(artwork(4, arrival)).toString()).commit());
        String afterArrival = reopened.list().toString();
        assertEquals(0, reopened.removeWorks(frozen).length());
        assertEquals(afterArrival, new Journal(context, media).list().toString());
        assertTrue(arrival.isFile());
    }

    @Test public void sharedArtworkDraftTasksAndExportRemainReadable() throws Exception {
        File shared = original(1), draftImage = original(2), draftSource = original(3), waiting = original(4);
        File multipart = original(5), bodyImage = original(6), legacyResult = original(21);
        File privateResult = original(7), sameNameReference = write(media.refs, privateResult.getName());
        File sharedThumb = thumb(shared), referenceThumb = thumb(sameNameReference);
        File referenceOnly = write(media.refs, id(8) + ".png"), referenceOnlyThumb = thumb(referenceOnly);
        org.robolectric.shadows.ShadowEnvironment.setExternalStorageState(Environment.MEDIA_MOUNTED);
        File publicPictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
        Files.createDirectories(publicPictures.toPath()); // Robolectric sandbox, not an app-private directory.
        File export = write(publicPictures, privateResult.getName());
        byte[] exportBefore = Files.readAllBytes(export.toPath());
        saveArt(rows(artwork(1, shared), artwork(2, draftImage), artwork(3, draftSource), artwork(4, waiting),
                artwork(5, multipart), artwork(6, bodyImage), artwork(7, privateResult), artwork(8, referenceOnly),
                artwork(9, legacyResult), artwork(10, shared)));
        journal.saveDraft(new JSONObject().put("prompt", "draft @参考图2").put("refs", rows(JSONObject.NULL,
                ref(draftImage).put("originFile", draftSource.getName()))).toString());
        // Seed the persisted waiting order without calling the image decoder or a network transport.
        String waitingRows = rows(new JSONObject().put("ticket", id(22)).put("snapshot",
                new JSONObject().put("refs", rows(ref(waiting))))).toString();
        assertTrue(journal.p.edit().putString(WaitingOrders.QUEUE_KEY, waitingRows).commit());
        JSONObject plan = new JSONObject().put("files", rows(ref(multipart))).put("body", new JSONObject()
                .put("images", rows(new JSONObject().put("$studioFile", bodyImage.getName()))));
        journal.admit(new JSONObject().put("id", id(20)).put("phase", JobLedger.GENERATING), plan, null);
        assertEquals(2, journal.job(id(20)).getJSONArray("inputFiles").length());
        journal.pending(new JSONObject().put("id", id(21)).put("meta", new JSONObject().put("referenceCount", 0)));
        String jobsBefore = journal.p.getString(JobLedger.KEY, null);
        String draftBefore = journal.p.getString("draft", null);
        String receiptBefore = journal.p.getString(WaitingOrders.RECEIPT_KEY, null);

        assertEquals(9, journal.removeWorks(rows(id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8), id(9))).length());
        Journal reopened = new Journal(context, new MediaFiles(context));
        assertEquals(rows(artwork(10, shared)).toString(), reopened.list().toString());
        assertEquals(waitingRows, reopened.p.getString(WaitingOrders.QUEUE_KEY, null));
        assertEquals(jobsBefore, reopened.p.getString(JobLedger.KEY, null));
        assertEquals(draftBefore, reopened.p.getString("draft", null));
        assertEquals(receiptBefore, reopened.p.getString(WaitingOrders.RECEIPT_KEY, null));
        for (File protectedFile : new File[]{shared, sharedThumb, draftImage, draftSource, waiting,
                multipart, bodyImage, legacyResult, sameNameReference, referenceThumb, referenceOnly, referenceOnlyThumb}) {
            assertTrue(protectedFile.toString(), protectedFile.isFile());
        }
        assertFalse(privateResult.isFile());
        assertArrayEquals(exportBefore, Files.readAllBytes(export.toPath()));
        reopened.remove(id(10)); // Viewer uses the same strict deletion path.
        assertFalse(shared.isFile());
        assertFalse(sharedThumb.isFile());
    }

    @Test public void damagedDependencyMetadataKeepsBytesButDoesNotWidenDeletion() throws Exception {
        File sibling = original(11);
        JSONObject damagedRow = new JSONObject().put("media", "not an object");
        JSONArray unselected = rows(17, JSONObject.NULL, damagedRow, artwork(11, sibling));
        String[] keys = {WaitingOrders.QUEUE_KEY, JobLedger.KEY, "draft"};
        String[] values = {"[{\"snapshot\":{\"refs\":[null]}}]", "[null]", "{\"refs\":[\"unreadable\"]}"};
        for (int i = 0; i < keys.length; i++) {
            int work = 12 + i;
            File image = original(work), thumbnail = thumb(image);
            saveArt(rows(17, artwork(work, image), JSONObject.NULL, damagedRow, artwork(11, sibling)));
            assertTrue(journal.p.edit().putString(keys[i], values[i]).commit());
            assertEquals(rows(id(work)).toString(), journal.removeWorks(rows(id(work))).toString());
            assertEquals(unselected.toString(), journal.list().toString());
            assertEquals(values[i], journal.p.getString(keys[i], null));
            assertTrue(image.isFile());
            assertTrue(thumbnail.isFile());
            assertTrue(journal.p.edit().remove(keys[i]).commit());
        }
        assertTrue(sibling.isFile());
    }

    @Test public void failedCommitRestoresHistoryAndDoesNotDeleteFiles() throws Exception {
        File selected = original(15), thumbnail = thumb(selected), sibling = original(16);
        JSONArray before = rows(artwork(15, selected), artwork(16, sibling));
        saveArt(before);
        // Android can still change the in-memory SharedPreferences map when commit returns false.
        // Force that failure once after forwarding the write so rollback is observable.
        AtomicBoolean failOnce = new AtomicBoolean(true);
        SharedPreferences actual = journal.p;
        SharedPreferences failing = SharedPreferences.class.cast(Proxy.newProxyInstance(getClass().getClassLoader(),
                new Class<?>[]{SharedPreferences.class}, (proxy, method, args) -> {
                    if (!"edit".equals(method.getName())) return invoke(actual, method, args);
                    SharedPreferences.Editor realEditor = actual.edit();
                    return Proxy.newProxyInstance(getClass().getClassLoader(), new Class<?>[]{SharedPreferences.Editor.class},
                            (editor, operation, arguments) -> {
                                Object result = invoke(realEditor, operation, arguments);
                                if ("commit".equals(operation.getName()) && failOnce.getAndSet(false)) return false;
                                return result == realEditor ? editor : result;
                            });
                }));
        Context failingContext = new ContextWrapper(context) {
            @Override public SharedPreferences getSharedPreferences(String name, int mode) { return failing; }
        };
        Journal failingJournal = new Journal(failingContext, media);
        assertThrows(IOException.class, () -> failingJournal.removeWorks(rows(id(15))));
        assertFalse(failOnce.get());
        assertEquals(before.toString(), new Journal(context, media).list().toString());
        assertTrue(selected.isFile());
        assertTrue(thumbnail.isFile());
        assertTrue(sibling.isFile());
        assertEquals(rows(id(15)).toString(), journal.removeWorks(rows(id(15))).toString());
        assertFalse(selected.isFile());
        assertTrue(sibling.isFile());
    }

    private void saveArt(JSONArray art) { assertTrue(journal.p.edit().putString("art", art.toString()).commit()); }
    private static String id(int suffix) { return String.format(Locale.ROOT, "0a000000-0000-0000-0000-%012d", suffix); }
    private static JSONArray rows(Object... values) { JSONArray out = new JSONArray(); for (Object value : values) out.put(value); return out; }
    private static JSONObject ref(File file) throws Exception { return new JSONObject().put("file", file.getName()); }
    private static JSONObject artwork(int id, File file) throws Exception { return new JSONObject().put("id", id(id)).put("media", ref(file)); }
    private File original(int suffix) throws IOException { return write(media.originals, id(suffix) + ".png"); }
    private File thumb(File image) throws IOException { return write(media.thumbs, image.getName() + ".jpg"); }
    private static File write(File parent, String name) throws IOException {
        assertNotNull(parent);
        File file = new File(parent, name);
        Files.write(file.toPath(), new byte[]{1, 2, 3, 4});
        return file;
    }
    private static Object invoke(Object target, Method method, Object[] args) throws Throwable {
        try { return method.invoke(target, args); }
        catch (InvocationTargetException e) { throw e.getCause(); }
    }
}
