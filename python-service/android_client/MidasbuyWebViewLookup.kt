package com.example.pubgmtopup.lookup

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject

sealed class WebViewLookupResult {
    data class Success(val nickname: String) : WebViewLookupResult()
    data class Error(val message: String) : WebViewLookupResult()
}

/**
 * Backend-less on-device PUBG Mobile Player ID lookup using an offscreen Android WebView.
 * Preserves native Android hardware/OS fingerprints, real viewport dimensions, and natural
 * resource loading to pass Midasbuy's client risk-control checks (avoids Error 567).
 */
class MidasbuyWebViewLookup(private val context: Context) {

    companion object {
        private const val TARGET_URL =
            "https://www.midasbuy.com/midasbuy/pk/buy/pubgm" +
                "?from=self.midasbuy_saas&r_activity_id=Activity_1795059325_LRTXDG" +
                "#/pages/shop/redeem"

        private const val TIMEOUT_MS = 30_000L
    }

    private val mainHandler = Handler(Looper.getMainLooper())

    @SuppressLint("SetJavaScriptEnabled")
    fun lookup(
        playerId: String,
        parentContainer: ViewGroup,
        onResult: (WebViewLookupResult) -> Unit
    ) {
        val cleanedId = playerId.trim()
        if (!Regex("^\\d{5,15}$").matches(cleanedId)) {
            onResult(
                WebViewLookupResult.Error(
                    "player_id must be a numeric PUBG Mobile UID between 5 and 15 digits."
                )
            )
            return
        }

        mainHandler.post {
            var completed = false
            val webView = WebView(context)

            fun finish(result: WebViewLookupResult) {
                if (completed) return
                completed = true
                mainHandler.removeCallbacksAndMessages(null)
                webView.stopLoading()
                webView.removeJavascriptInterface("AndroidLookupBridge")
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
                onResult(result)
            }

            // Use realistic phone dimensions (never 1x1) and hide via alpha=0 + non-interactive
            // so window.innerWidth / innerHeight match a real mobile browser session.
            val widthPx = (412 * context.resources.displayMetrics.density).toInt().coerceAtLeast(360)
            val heightPx = (860 * context.resources.displayMetrics.density).toInt().coerceAtLeast(640)
            webView.alpha = 0f
            webView.isFocusable = false
            webView.isFocusableInTouchMode = false
            webView.translationX = 10_000f
            parentContainer.addView(webView, ViewGroup.LayoutParams(widthPx, heightPx))

            val settings: WebSettings = webView.settings
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.cacheMode = WebSettings.LOAD_DEFAULT

            // Keep native Android OS/Chrome UA consistent with navigator.platform;
            // only strip the "; wv" WebView marker so Midasbuy treats it as Chrome Mobile.
            val nativeUa = settings.userAgentString
            settings.userAgentString = nativeUa.replace("; wv)", ")")

            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

            val bridge = object {
                @JavascriptInterface
                fun onLookupComplete(rawJson: String) {
                    mainHandler.post {
                        try {
                            val obj = JSONObject(rawJson)
                            if (obj.optString("status") == "success") {
                                val nick = obj.optString("nickname").trim()
                                if (nick.isNotEmpty()) {
                                    finish(WebViewLookupResult.Success(nick))
                                } else {
                                    finish(WebViewLookupResult.Error("Nickname rendered empty."))
                                }
                            } else {
                                finish(
                                    WebViewLookupResult.Error(
                                        obj.optString("message", "Lookup failed")
                                    )
                                )
                            }
                        } catch (e: Exception) {
                            finish(WebViewLookupResult.Error(e.message ?: "Invalid response"))
                        }
                    }
                }
            }

            webView.addJavascriptInterface(bridge, "AndroidLookupBridge")

            mainHandler.postDelayed(
                { finish(WebViewLookupResult.Error("Timed out waiting for Midasbuy DOM response.")) },
                TIMEOUT_MS
            )

            webView.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    if (completed || url == null || !url.contains("midasbuy.com")) return

                    val escapedId = JSONObject.quote(cleanedId)
                    webView.evaluateJavascript(buildAutomationScript(escapedId), null)
                }
            }

            webView.loadUrl(TARGET_URL)
        }
    }

    private fun buildAutomationScript(quotedPlayerId: String): String {
        return """
            (function() {
              if (window.__midasbuyLookupRunning) return;
              window.__midasbuyLookupRunning = true;

              const PLAYER_ID = $quotedPlayerId;
              let stage = 'wait_entry';
              let dispatched = false;
              let inputTypedAt = 0;

              function emit(payload) {
                if (dispatched) return;
                dispatched = true;
                clearInterval(timer);
                if (window.AndroidLookupBridge) {
                  window.AndroidLookupBridge.onLookupComplete(JSON.stringify(payload));
                }
              }

              // Clear previously cached player login state cleanly before interaction
              try {
                const staleKeys = [];
                for (let i = 0; i < localStorage.length; i++) {
                  const k = localStorage.key(i);
                  if (k && (k.startsWith('loginrecord_') || k === 'PAGEDOO_USER' || k === '__RCPreOpenId__')) {
                    staleKeys.push(k);
                  }
                }
                if (staleKeys.length > 0 && !sessionStorage.getItem('__midasbuy_cleaned')) {
                  staleKeys.forEach(k => localStorage.removeItem(k));
                  sessionStorage.setItem('__midasbuy_cleaned', '1');
                  location.reload();
                  return;
                }
              } catch (_) {}

              function setNativeValue(el, value) {
                const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
                if (proto && proto.set) {
                  proto.set.call(el, value);
                } else {
                  el.value = value;
                }
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
              }

              const timer = setInterval(() => {
                if (dispatched) return;

                try {
                  // Dismiss cookie banner if present
                  const cookieBtn = Array.from(document.querySelectorAll('div, button')).find(
                    el => (el.textContent || '').trim() === 'Accept All Optional Cookies' && el.offsetParent !== null
                  );
                  if (cookieBtn) cookieBtn.click();

                  if (stage === 'wait_entry') {
                    // If the exact requested ID is already displayed in DOM, return immediately
                    const existingId = document.querySelector('[class*="MidasbuyUI-id_"]');
                    const existingName = document.querySelector('[class*="MidasbuyUI-name_"]');
                    if (existingId && existingName && (existingId.textContent || '').includes(PLAYER_ID)) {
                      const nick = (existingName.textContent || '').trim();
                      if (nick) {
                        emit({ status: 'success', nickname: nick });
                        return;
                      }
                    }

                    const entry = document.querySelector('[data-id="player_id_entry_outside"], [class*="MidasbuyUI-user_tab_box_"]');
                    if (entry && entry.offsetParent !== null) {
                      entry.click();
                      stage = 'wait_iframe_input';
                    }
                    return;
                  }

                  if (stage === 'wait_iframe_input') {
                    const iframe = document.querySelector('iframe[src*="playerid_enter"]');
                    if (!iframe || !iframe.contentDocument) return;
                    const doc = iframe.contentDocument;
                    const input = doc.querySelector('input[placeholder*="Player ID" i], input:not([type="hidden"])');
                    if (!input || input.offsetParent === null) return;

                    input.focus();
                    setNativeValue(input, PLAYER_ID);
                    inputTypedAt = Date.now();
                    stage = 'click_ok';
                    return;
                  }

                  if (stage === 'click_ok') {
                    if (Date.now() - inputTypedAt < 350) return;
                    const iframe = document.querySelector('iframe[src*="playerid_enter"]');
                    const doc = iframe && iframe.contentDocument;
                    if (!doc) return;
                    const okBtn = Array.from(doc.querySelectorAll('button, div, span')).find(
                      el => (el.textContent || '').trim().toUpperCase() === 'OK' && el.offsetParent !== null
                    );
                    if (okBtn) {
                      okBtn.click();
                      stage = 'wait_result';
                    }
                    return;
                  }

                  if (stage === 'wait_result') {
                    const nickEl = document.querySelector('[class*="MidasbuyUI-name_"]');
                    if (nickEl && nickEl.offsetParent !== null) {
                      const nickname = (nickEl.textContent || '').trim();
                      if (nickname) {
                        emit({ status: 'success', nickname });
                        return;
                      }
                    }

                    const iframe = document.querySelector('iframe[src*="playerid_enter"]');
                    const doc = iframe && iframe.contentDocument;
                    if (doc) {
                      const bodyText = (doc.body && doc.body.innerText) || '';
                      const errMatch = bodyText.match(/(Invalid Game ID[^\n]*|Error\s*\d+[^\n]*|567[^\n]*)/i);
                      if (errMatch) {
                        emit({ status: 'error', message: errMatch[1].trim() });
                        return;
                      }
                    }
                  }
                } catch (err) {
                  emit({ status: 'error', message: String(err && err.message ? err.message : err) });
                }
              }, 300);
            })();
        """.trimIndent()
    }
}
