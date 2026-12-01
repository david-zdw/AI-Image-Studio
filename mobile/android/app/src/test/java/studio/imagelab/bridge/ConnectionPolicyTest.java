package studio.imagelab.bridge;

import android.content.Context;
import okhttp3.OkHttpClient;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(manifest=Config.NONE,sdk=28)
public class ConnectionPolicyTest {
    @Test public void reopenedVaultRejectsUnapprovedHttpBeforeModelsOrGeneration() throws Exception {
        Context ctx=RuntimeEnvironment.getApplication();
        String origin="http://gateway.example.invalid:8080",provider="openai";
        android.content.SharedPreferences prefs=ctx.getSharedPreferences("studio_journal_v1",Context.MODE_PRIVATE);
        // An unrelated prior approval and an opaque stored blob are not authorization.
        assertTrue(prefs.edit().clear()
                .putString("connection.http.scope.openai","openai|http://gateway.example.invalid:8081")
                .putString("connection.key.openai|"+origin,"synthetic-opaque-ciphertext")
                .commit());
        KeyVault reopened=new KeyVault(ctx);
        MediaFiles media=new MediaFiles(ctx);
        StudioHttp net=new StudioHttp(media,reopened,new Journal(ctx,media),new OkHttpClient.Builder()
                .addInterceptor(chain->{throw new AssertionError("Unapproved request reached transport");}));
        assertFalse(reopened.has(Gateway.scope(provider,origin)));
        JSONObject plan=new JSONObject().put("url",origin+"/v1/models").put("provider",provider)
                .put("credentialOrigin",origin).put("auth","bearer");
        IllegalArgumentException models=assertThrows(IllegalArgumentException.class,()->net.models(plan));
        assertTrue(models.getMessage().contains("确认"));
        JSONObject receipt=new JSONObject().put("provider",provider).put("origin",origin).put("auth","bearer");
        plan.put("url",origin+"/v1/images/generations").put("body",new JSONObject());
        IllegalArgumentException generation=assertThrows(IllegalArgumentException.class,()->net.prepareJobRequest(plan,receipt));
        assertTrue(generation.getMessage().contains("确认"));
    }
}
