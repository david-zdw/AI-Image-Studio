package studio.imagelab.bridge;

import org.junit.*;
import org.junit.rules.TemporaryFolder;
import static org.junit.Assert.*;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

public class ReplyTest {
    @Rule public TemporaryFolder tmp=new TemporaryFolder();
    private String parse(String json,File f)throws Exception{return ImageReply.read(new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)),f);}
    @Test public void incrementalGeminiAndAgnes()throws Exception{byte[] blob=new byte[2*1024*1024+3];new Random(42).nextBytes(blob);String base=Base64.getEncoder().encodeToString(blob);for(String s:new String[]{"{\"data\":[{\"b64_json\":\""+base+"\"}]}","{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"explanation\"},{\"inlineData\":{\"mimeType\":\"image/png\",\"data\":\""+base+"\"}}]}}]}"}){File f=tmp.newFile();assertNull(parse(s,f));assertArrayEquals(blob,Files.readAllBytes(f.toPath()));}}
    @Test public void URLAndErrors()throws Exception{File file=tmp.newFile();assertEquals("https://cdn.example.org/f?sig=test",parse("{\"code\":200,\"data\":[{\"url\":\"https://cdn.example.org/f?sig=test\"}]}",file));for(String s:new String[]{"{}","{\"code\":111,\"data\":{\"url\":\"https://unusable.example/a\"}}","{\"error\":{\"message\":\"bad input\"}}","{\"data\":["})assertThrows(IOException.class,()->parse(s,file));}
    @Test public void malformedAndSignedURLScope(){assertEquals("agnes|https://example.org",Gateway.scope("agnes","https://EXAMPLE.org:443/api"));assertNotEquals(Gateway.scope("agnes","https://example.org"),Gateway.scope("grok","https://example.org"));assertNotEquals(Gateway.scope("agnes","https://example.org"),Gateway.scope("agnes","https://example.org:444"));assertThrows(IllegalArgumentException.class,()->Gateway.secure("http://example.org/a",true));assertThrows(IllegalArgumentException.class,()->Gateway.secure("https://u@example.org/a",true));assertThrows(IllegalArgumentException.class,()->Gateway.secure("https://example.org/a?key=not-an-api-key",false));assertThrows(IllegalArgumentException.class,()->Gateway.scope("missing","https://example.org"));}
}
