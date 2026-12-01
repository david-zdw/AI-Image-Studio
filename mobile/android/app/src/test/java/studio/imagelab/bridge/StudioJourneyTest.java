package studio.imagelab.bridge;

import android.content.Context;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.Proxy;
import java.util.Base64;
import java.util.Collections;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLPeerUnverifiedException;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okhttp3.mockwebserver.SocketPolicy;
import okhttp3.tls.HandshakeCertificates;
import okhttp3.tls.HeldCertificate;
import okio.Buffer;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest = Config.NONE, sdk = 28)
public class StudioJourneyTest {
    private static final String PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kS1cAAAAASUVORK5CYII=";
    private static final byte[] IMAGE = Base64.getDecoder().decode(PIXEL);
    private static final String KEY = "local-fixture-value";
    private static final String PROVIDER = "provider.studio.test";
    private static final String CDN = "cdn.studio.test";
    private MockWebServer provider, cdn;
    private StudioHttp net;
    private MediaFiles media;
    private Journal journal;
    private String origin;
    private Context context;
    private HandshakeCertificates trusted;
    private InetAddress loopback;

    @Before public void setup() throws Exception {
        context = RuntimeEnvironment.getApplication();
        media = new MediaFiles(context);
        journal = new Journal(context, media);
        assertTrue(journal.p.edit().clear().commit());
        loopback = InetAddress.getByAddress(new byte[]{127, 0, 0, 1});
        HeldCertificate cert = new HeldCertificate.Builder().commonName("Studio local fixture")
                .addSubjectAlternativeName(PROVIDER).addSubjectAlternativeName(CDN).build();
        HandshakeCertificates server = new HandshakeCertificates.Builder().heldCertificate(cert).build();
        trusted = new HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate()).build();
        provider = new MockWebServer();
        cdn = new MockWebServer();
        provider.useHttps(server.sslSocketFactory(), false);
        cdn.useHttps(server.sslSocketFactory(), false);
        provider.start(loopback, 0);
        cdn.start(loopback, 0);
        origin = url(provider, PROVIDER, "").replaceFirst("/$", "");
        net = network(journal, trusted);
    }

    @After public void stop() throws Exception {
        try {
            if (provider != null) provider.shutdown();
        } finally {
            if (cdn != null) cdn.shutdown();
        }
    }

    private StudioHttp network(Journal j, HandshakeCertificates trust) {
        OkHttpClient.Builder client = new OkHttpClient.Builder().proxy(Proxy.NO_PROXY)
                .dns(host -> Collections.singletonList(loopback));
        if (trust != null) client.sslSocketFactory(trust.sslSocketFactory(), trust.trustManager());
        return new StudioHttp(media, scope -> {
            assertEquals("agnes|" + origin, scope);
            return KEY;
        }, j, client);
    }

    private static String url(MockWebServer server, String host, String path) {
        // MockWebServer.url relies on InetAddress#getHostName, which can reverse-resolve
        // loopback to the Robolectric/Windows host name. Keep URL and SAN deterministic.
        return new HttpUrl.Builder().scheme("https").host(host).port(server.getPort())
                .encodedPath("/" + path).build().toString();
    }

    private static RecordedRequest request(MockWebServer server) throws InterruptedException {
        RecordedRequest req = server.takeRequest(3, TimeUnit.SECONDS);
        assertNotNull("expected a local fixture request", req);
        return req;
    }

    private JSONObject plan() throws Exception {
        return new JSONObject().put("url", origin + "/v1/images/generations")
                .put("credentialOrigin", origin).put("provider", "agnes").put("auth", "bearer")
                .put("encoding", "json").put("body", new JSONObject().put("prompt", "test only"));
    }

    private JSONObject meta() throws Exception {
        return new JSONObject().put("provider", "agnes").put("prompt", "local synthetic scene");
    }

    private static MockResponse json(String s) {
        return new MockResponse().setHeader("Content-Type", "application/json").setBody(s);
    }

    private static MockResponse image() {
        return new MockResponse().setHeader("Content-Type", "image/png").setBody(new Buffer().write(IMAGE));
    }

    private static MockResponse redirect(String to) {
        return new MockResponse().setResponseCode(302).setHeader("Location", to);
    }

    private static MockResponse link(String url) throws Exception {
        return json(new JSONObject().put("data", new JSONArray().put(new JSONObject().put("url", url))).toString());
    }

    private static void assertNoKey(RecordedRequest req) {
        assertNull(req.getHeader("Authorization"));
        assertNull(req.getHeader("x-goog-api-key"));
        assertNull(req.getHeader("Cookie"));
    }

    @Test public void textToImageOfflineAfterRestart() throws Exception {
        provider.enqueue(json("{\"data\":[{\"b64_json\":\"" + PIXEL + "\"}]}"));
        JSONObject out = net.generate(plan(), meta());
        assertEquals("ready", out.getString("status"));
        String file = out.getJSONObject("item").getJSONObject("media").getString("file");
        assertTrue(media.get(file).length() > 0);
        assertEquals(1, new Journal(context, media).state().getJSONArray("history").length());
        RecordedRequest submitted = request(provider);
        assertEquals("POST", submitted.getMethod());
        assertEquals("Bearer " + KEY, submitted.getHeader("Authorization"));
        assertEquals(1, provider.getRequestCount());
        assertFalse(journal.state().toString().contains(KEY));
        assertTrue(journal.state().isNull("pending"));
    }

    @Test public void retryDownloadOnlyNoCredsToCDN() throws Exception {
        provider.enqueue(link(origin + "/get-image?ticket=fixture"));
        assertEquals("download", net.generate(plan().put("auth", "google+bearer"), meta()).getString("status"));
        String state = journal.state().toString();
        assertFalse(state.contains("ticket"));
        assertFalse(state.contains("credentialOrigin"));
        // Reconstruct the native transport and receipt, like a process restart.
        Journal reopened = new Journal(context, media);
        StudioHttp resumed = network(reopened, trusted);
        assertThrows(IllegalStateException.class, () -> resumed.generate(plan(), meta()));
        // The same hostname on a different port is still a different origin.
        for (int i = 0; i < 2; i++) provider.enqueue(redirect(url(cdn, PROVIDER, "art") + "?signature=fixture"));
        cdn.enqueue(new MockResponse().setResponseCode(503));
        cdn.enqueue(image());
        assertThrows(IOException.class, resumed::retrieve);
        assertEquals("download", reopened.pending().getString("phase"));
        assertEquals(0, reopened.list().length());
        JSONObject item = resumed.retrieve();
        assertEquals("image/png", item.getJSONObject("media").getString("mime"));
        assertEquals(3, provider.getRequestCount());
        assertEquals("POST", request(provider).getMethod());
        for (int i = 0; i < 2; i++) {
            RecordedRequest first = request(provider), cross = request(cdn);
            assertEquals("GET", first.getMethod());
            assertEquals("/get-image?ticket=fixture", first.getPath());
            assertEquals("Bearer " + KEY, first.getHeader("Authorization"));
            assertEquals(KEY, first.getHeader("x-goog-api-key"));
            assertEquals("GET", cross.getMethod());
            assertEquals("/art?signature=fixture", cross.getPath());
            assertNoKey(cross);
        }
        assertNull(reopened.pending());
        assertEquals(1, reopened.list().length());
        assertThrows(IllegalStateException.class, resumed::retrieve);
    }

    @Test public void externalDownloadNeverReattachesCredentialsAfterRedirect() throws Exception {
        provider.enqueue(link(url(cdn, CDN, "art")));
        cdn.enqueue(redirect(origin + "/signed?ticket=fixture"));
        provider.enqueue(image());
        assertEquals("download", net.generate(plan().put("auth", "google+bearer"), meta()).getString("status"));
        net.retrieve();
        assertEquals("POST", request(provider).getMethod());
        assertNoKey(request(cdn));
        RecordedRequest returned = request(provider);
        assertEquals("GET", returned.getMethod());
        assertNoKey(returned);
    }

    @Test public void disconnectNeverResubmitsGeneration() throws Exception {
        provider.enqueue(new MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST));
        provider.enqueue(image()); // A replay would complete instead of propagating the disconnect.
        assertThrows(IOException.class, () -> net.generate(plan(), meta()));
        RecordedRequest submitted = request(provider);
        assertEquals("POST", submitted.getMethod());
        assertEquals("test only", new JSONObject(submitted.getBody().readUtf8()).getString("prompt"));
        Journal reopened = new Journal(context, media);
        assertEquals("unknown", reopened.pending().getString("phase"));
        StudioHttp resumed = network(reopened, trusted);
        assertThrows(IllegalStateException.class, resumed::retrieve);
        assertThrows(IllegalStateException.class, () -> resumed.generate(plan(), meta()));
        assertEquals(1, provider.getRequestCount());
        assertEquals(0, reopened.list().length());
    }

    @Test public void generationDoesNotFollowRedirectOrRetry503() throws Exception {
        provider.enqueue(redirect(url(cdn, CDN, "generation")));
        provider.enqueue(new MockResponse().setResponseCode(503).setHeader("Retry-After", "0"));
        provider.enqueue(image());
        assertTrue(assertThrows(IOException.class, () -> net.generate(plan(), meta())).getMessage().contains("302"));
        assertEquals("POST", request(provider).getMethod());
        assertEquals("unknown", journal.pending().getString("phase"));
        assertEquals(0, cdn.getRequestCount());
        journal.clear(); // Explicit user decision, never automatically replay.
        assertTrue(assertThrows(IOException.class, () -> net.generate(plan(), meta())).getMessage().contains("503"));
        assertEquals("POST", request(provider).getMethod());
        assertEquals(2, provider.getRequestCount());
        assertEquals("unknown", journal.pending().getString("phase"));
    }

    @Test public void explicitRejectionClearsButTimeoutAndInvalidMediaStayUnknown() throws Exception {
        provider.enqueue(new MockResponse().setResponseCode(401));
        provider.enqueue(new MockResponse().setResponseCode(408));
        provider.enqueue(new MockResponse().setHeader("Content-Type", "image/png").setBody("not an image"));
        assertTrue(assertThrows(IOException.class, () -> net.generate(plan(), meta())).getMessage().contains("401"));
        assertNull(journal.pending());
        assertTrue(assertThrows(IOException.class, () -> net.generate(plan(), meta())).getMessage().contains("408"));
        assertEquals("unknown", journal.pending().getString("phase"));
        journal.clear();
        assertThrows(IOException.class, () -> net.generate(plan(), meta()));
        assertEquals("unknown", journal.pending().getString("phase"));
        assertEquals(0, journal.list().length());
        assertEquals(3, provider.getRequestCount());
    }

    @Test public void downloadRejectsDowngradeAndInvalidMediaWithoutLosingReceipt() throws Exception {
        provider.enqueue(link(origin + "/get-image"));
        provider.enqueue(redirect("http://" + PROVIDER + ":" + cdn.getPort() + "/art"));
        provider.enqueue(new MockResponse().setHeader("Content-Type", "image/png").setBody("not an image"));
        provider.enqueue(image());
        net.generate(plan(), meta());
        String id = journal.pending().getString("id");
        assertThrows(IllegalArgumentException.class, net::retrieve);
        assertEquals(0, cdn.getRequestCount());
        assertEquals(id, journal.pending().getString("id"));
        assertThrows(IOException.class, net::retrieve);
        assertEquals(id, journal.pending().getString("id"));
        assertEquals(0, journal.list().length());
        assertEquals(id, net.retrieve().getString("id"));
        assertNull(journal.pending());
        assertEquals(4, provider.getRequestCount());
        assertEquals("POST", request(provider).getMethod());
        for (int i = 0; i < 3; i++) assertEquals("GET", request(provider).getMethod());
    }

    @Test public void fixtureTrustDoesNotDisableHostnameVerification() throws Exception {
        String wrong = url(cdn, "bad-name.studio.test", "art");
        provider.enqueue(link(wrong));
        net.generate(plan(), meta());
        assertThrows(SSLPeerUnverifiedException.class, net::retrieve);
        assertEquals("download", journal.pending().getString("phase"));
    }

    @Test public void defaultTlsRejectsTestCertificate() throws Exception {
        StudioHttp untrusted = network(journal, null);
        assertThrows(javax.net.ssl.SSLHandshakeException.class, () -> untrusted.generate(plan(), meta()));
        assertEquals("unknown", journal.pending().getString("phase"));
    }

    @Test public void multipartUsesNativeSourceInOrder() throws Exception {
        JSONObject f = media.importStream(new ByteArrayInputStream(IMAGE));
        JSONObject plan = plan().put("encoding", "multipart").put("files", new JSONArray().put(f).put(f));
        provider.enqueue(image());
        net.generate(plan, meta());
        RecordedRequest rec = request(provider);
        assertTrue(rec.getHeader("Content-Type").startsWith("multipart/form-data; boundary="));
        String body = rec.getBody().readUtf8();
        assertTrue(body.contains("name=\"prompt\""));
        int a = body.indexOf("name=\"image\"; filename=\"reference-1.png\"");
        int b = body.indexOf("name=\"image\"; filename=\"reference-2.png\"");
        assertTrue(a > 0 && b > a);
    }

    @Test public void inlineRefIsActualNativeDataNotSentinel() throws Exception {
        JSONObject f = media.importStream(new ByteArrayInputStream(IMAGE));
        JSONObject p = plan();
        p.getJSONObject("body").put("extra_body", new JSONObject().put("image", new JSONArray()
                .put(new JSONObject().put("$studioFile", f.getString("file")).put("as", "data-url"))));
        provider.enqueue(image());
        net.generate(p, meta());
        JSONObject req = new JSONObject(request(provider).getBody().readUtf8());
        assertEquals("data:image/png;base64," + PIXEL, req.getJSONObject("extra_body").getJSONArray("image").getString(0));
    }

    @Test public void preflightFailuresDoNotSendOrCreateReceipt() throws Exception {
        assertThrows(IllegalArgumentException.class, () -> net.generate(plan().put("auth", "unexpected"), meta()));
        assertThrows(IllegalArgumentException.class, () -> net.generate(plan().put("url", url(cdn, CDN, "generation")), meta()));
        StudioHttp noKey = new StudioHttp(media, scope -> { throw new IllegalStateException("missing synthetic key"); }, journal);
        assertThrows(IllegalStateException.class, () -> noKey.generate(plan(), meta()));
        assertEquals(0, provider.getRequestCount());
        assertEquals(0, cdn.getRequestCount());
        assertNull(journal.pending());
    }

    @Test public void receiptMetadataDoesNotKeepNetworkFields() throws Exception {
        provider.enqueue(link(url(cdn, CDN, "signed") + "?ticket=fixture"));
        JSONObject metadata = meta().put("apiKey", KEY).put("body", new JSONObject().put("token", KEY))
                .put("options", new JSONObject().put("quality", "high").put("key", KEY));
        net.generate(plan(), metadata);
        assertFalse(journal.pending().toString().contains(KEY));
        JSONObject view = journal.state().getJSONObject("pending");
        assertFalse(view.has("url"));
        assertFalse(view.has("origin"));
        assertFalse(view.has("auth"));
        assertEquals("high", view.getJSONObject("meta").getJSONObject("options").getString("quality"));
    }

    @Test public void draftRestoresMediaAndKeepsMissingSlot() throws Exception {
        assertEquals(0, journal.loadDraft().length());
        journal.settings("{\"theme\":\"dark\"}");
        provider.enqueue(image());
        net.generate(plan(), meta());
        provider.enqueue(link(origin + "/pending"));
        net.generate(plan(), meta());
        String receipt = journal.pending().getString("id");
        JSONObject gone = media.importStream(new ByteArrayInputStream(IMAGE));
        JSONObject keep = media.importStream(new ByteArrayInputStream(IMAGE));
        String originFile = journal.list().getJSONObject(0).getJSONObject("media").getString("file");
        JSONObject info = new JSONObject().put("file", keep.getString("file")).put("originFile", originFile)
                .put("isMarked", true).put("notes", new JSONArray().put("标注")).put("uri", "bad-uri").put("key", KEY);
        JSONObject draft = new JSONObject().put("prompt", "场景 @2").put("parentId", "parent").put("focusId", "focus")
                .put("lens", new JSONObject().put("focal", 50).put("secret", KEY)).put("key", KEY)
                .put("refs", new JSONArray().put(gone).put(info));
        journal.saveDraft(draft.toString());
        assertFalse(journal.p.getString("draft", "").contains(KEY));
        assertFalse(journal.p.getString("draft", "").contains("bad-uri"));
        media.discard(gone.getString("file"));
        Journal reopened = new Journal(context, media);
        JSONObject restored = reopened.loadDraft();
        assertEquals("场景 @2", restored.getString("prompt"));
        assertEquals(50, restored.getJSONObject("lens").getInt("focal"));
        assertEquals("parent", restored.getString("parentId"));
        assertEquals("focus", restored.getString("focusId"));
        JSONArray refs = restored.getJSONArray("refs");
        assertEquals(2, refs.length());
        assertTrue(refs.isNull(0));
        JSONObject full = refs.getJSONObject(1);
        assertEquals(keep.getString("uri"), full.getString("uri"));
        assertEquals(keep.getString("thumb"), full.getString("thumb"));
        assertEquals(originFile, full.getString("originFile"));
        assertTrue(full.getBoolean("isMarked"));
        assertEquals("标注", full.getJSONArray("notes").getString(0));
        assertEquals("dark", reopened.state().getJSONObject("settings").getString("theme"));
        assertEquals(1, reopened.list().length());
        assertEquals(receipt, reopened.pending().getString("id"));
        assertEquals(2, provider.getRequestCount());
        char[] oversized = new char[110000];
        java.util.Arrays.fill(oversized, '图');
        assertThrows(IllegalArgumentException.class, () -> reopened.saveDraft(new JSONObject().put("prompt", new String(oversized)).toString()));
        assertEquals("场景 @2", reopened.loadDraft().getString("prompt"));
    }

    @Test public void inspirationUndoIsLocalAndOptionalOnUpgrade() throws Exception {
        journal.saveDraft(new JSONObject().put("prompt", "old v1").toString());
        assertFalse(journal.loadDraft().has("undoPrompt"));
        journal.saveDraft(new JSONObject().put("prompt", "from gallery").put("undoPrompt", "我的未完成草稿 @参考图1").toString());
        JSONObject restored = new Journal(context, media).loadDraft();
        assertEquals("我的未完成草稿 @参考图1", restored.getString("undoPrompt"));
        journal.saveDraft(new JSONObject().put("prompt", restored.getString("undoPrompt")).toString());
        assertFalse(journal.loadDraft().has("undoPrompt"));
        assertNull(journal.pending());
        assertEquals(0, provider.getRequestCount());
    }

    private JSONObject queuedPlan(String prompt) throws Exception {
        String model = "fixture-image-model";
        return plan().put("method", "POST").put("retryGeneration", false)
                .put("model", model).put("referenceCount", 0).put("files", new JSONArray())
                .put("body", new JSONObject().put("prompt", prompt).put("model", model));
    }

    private String freeze(Journal target, JSONObject plan) throws Exception {
        return target.waiting.enqueue(new JSONObject().put("id", "agnes")
                .put("profile", new JSONObject().put("baseUrl", origin))
                .put("mode", new JSONObject()).put("input", new JSONObject(plan.getJSONObject("body").toString()))
                .put("refs", new JSONArray()).put("plan", plan).toString()).getString("ticket");
    }

    @Test public void waitingClaimPrecedesTlsPostAndCancelledOrCompletedTicketsNeverReplay() throws Exception {
        JSONObject kept = queuedPlan("frozen lighthouse"), dropped = queuedPlan("frozen mountains");
        String ticket = freeze(journal, kept), cancelled = freeze(journal, dropped);
        Journal reopened = new Journal(context, media);
        StudioHttp resumed = network(reopened, trusted);
        JSONArray waiting = reopened.waiting.load();
        assertEquals(2, waiting.length());
        assertEquals(ticket, waiting.getJSONObject(0).getString("ticket"));
        assertEquals(cancelled, waiting.getJSONObject(1).getString("ticket"));
        assertNull(reopened.pending());
        assertTrue(reopened.waiting.cancel(cancelled));
        // Fail promptly if a regression sends a POST before the intended dispatch.
        provider.enqueue(new MockResponse().setResponseCode(500));
        assertThrows(IllegalStateException.class, () -> resumed.generateQueued(dropped, meta(), cancelled));
        assertThrows(IllegalArgumentException.class, () -> resumed.generateQueued(dropped, meta(), ticket));
        assertNull(reopened.pending());
        assertEquals(1, reopened.waiting.load().length());
        assertEquals(0, provider.getRequestCount());

        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        provider.setDispatcher(new okhttp3.mockwebserver.Dispatcher() {
            @Override public MockResponse dispatch(RecordedRequest ignored) throws InterruptedException {
                return release.await(15, TimeUnit.SECONDS) ? image() : new MockResponse().setResponseCode(500);
            }
        });
        java.util.concurrent.ExecutorService dispatch = java.util.concurrent.Executors.newSingleThreadExecutor();
        try {
            java.util.concurrent.Future<JSONObject> response = dispatch.submit(() -> resumed.generateQueued(kept, meta(), ticket));
            RecordedRequest post = request(provider);
            assertEquals("POST", post.getMethod());
            assertEquals("/v1/images/generations", post.getPath());
            assertEquals("Bearer " + KEY, post.getHeader("Authorization"));
            assertEquals("frozen lighthouse", new JSONObject(post.getBody().readUtf8()).getString("prompt"));
            Journal duringPost = new Journal(context, media);
            assertEquals(0, duringPost.waiting.load().length());
            assertFalse(duringPost.waiting.cancel(ticket));
            JSONObject receipt = duringPost.pending();
            assertEquals(ticket, receipt.getString("id"));
            assertEquals("generating", receipt.getString("phase"));
            assertEquals("frozen lighthouse", receipt.getJSONObject("meta").getString("prompt"));
            release.countDown();
            JSONObject out = response.get(10, TimeUnit.SECONDS);
            assertEquals("ready", out.getString("status"));
            JSONObject item = out.getJSONObject("item");
            assertEquals(ticket, item.getString("id"));
            assertEquals("frozen lighthouse", item.getString("prompt"));
            assertTrue(media.get(item.getJSONObject("media").getString("file")).isFile());
            Journal finished = new Journal(context, media);
            assertNull(finished.pending());
            assertEquals(1, finished.list().length());
            assertEquals(ticket, finished.list().getJSONObject(0).getString("id"));
            StudioHttp afterRestart = network(finished, trusted);
            assertThrows(IllegalStateException.class, () -> afterRestart.generateQueued(kept, meta(), ticket));
            assertThrows(IllegalStateException.class, () -> afterRestart.generateQueued(dropped, meta(), cancelled));
            assertEquals(1, provider.getRequestCount());
            assertEquals(0, cdn.getRequestCount());
        } finally {
            release.countDown();
            dispatch.shutdownNow();
        }
    }

    @Test public void legacyDownloadReceiptBlocksWaitingPostAndResumesWithOnlyGet() throws Exception {
        String download = url(cdn, CDN, "legacy.png") + "?signature=fixture";
        provider.enqueue(link(download));
        assertEquals("download", net.generate(plan(), meta()).getString("status"));
        RecordedRequest legacy = request(provider);
        assertEquals("POST", legacy.getMethod());
        String oldId = journal.pending().getString("id");
        JSONObject planned = queuedPlan("frozen after legacy");
        String ticket = freeze(journal, planned);
        Journal reopened = new Journal(context, media);
        StudioHttp resumed = network(reopened, trusted);
        assertNotEquals(oldId, ticket);
        provider.enqueue(new MockResponse().setResponseCode(500)); // An unexpected POST must not hang.
        assertThrows(IllegalStateException.class, () -> resumed.generateQueued(planned, meta(), ticket));
        assertEquals(1, provider.getRequestCount());
        assertEquals(0, cdn.getRequestCount());
        assertEquals("download", reopened.pending().getString("phase"));
        assertEquals(oldId, reopened.pending().getString("id"));
        assertEquals(ticket, reopened.waiting.load().getJSONObject(0).getString("ticket"));
        cdn.enqueue(image());
        JSONObject out = resumed.retrieve();
        assertEquals(oldId, out.getString("id"));
        assertTrue(media.get(out.getJSONObject("media").getString("file")).isFile());
        RecordedRequest get = request(cdn);
        assertEquals("GET", get.getMethod());
        assertEquals("/legacy.png?signature=fixture", get.getPath());
        assertNoKey(get);
        assertNull(reopened.pending());
        assertEquals(1, reopened.list().length());
        assertEquals(ticket, reopened.waiting.load().getJSONObject(0).getString("ticket"));
        assertThrows(IllegalStateException.class, resumed::retrieve);
        assertEquals(1, provider.getRequestCount());
        assertEquals(1, cdn.getRequestCount());
    }

    @Test public void listModelsDoesNotGenerate() throws Exception {
        provider.enqueue(json("{\"models\":[{\"name\":\"models/image-test\"},{\"id\":\"image-test\"}]}"));
        assertEquals("[\"image-test\"]", net.models(plan().put("url", origin + "/v1/models")).toString());
        assertEquals("GET", request(provider).getMethod());
        assertNull(journal.pending());
    }
}
