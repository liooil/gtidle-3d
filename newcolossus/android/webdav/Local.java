package io.idlegreg.newcolossus;

import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static io.idlegreg.newcolossus.GameActivity.*;

final class Local extends WebViewClient {
    static final String BASE="file:///android_asset/web/";
    static final String ENTRY=BASE+"launch.html";
    static void configure(WebSettings s){
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setBlockNetworkLoads(false);
    }
    @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
        return !r.isForMainFrame()||!(ENTRY).equals(r.getUrl().toString());
    }
    @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
        Uri u=r.getUrl();
        if(r.isForMainFrame())return (ENTRY).equals(u.toString())?null:blocked();
        if("https".equals(u.getScheme()) ||
           ("http".equals(u.getScheme()) && "127.0.0.1".equals(u.getHost())))return null;
        return u.toString().startsWith("file:///android_asset/")?null:blocked();
    }
}
