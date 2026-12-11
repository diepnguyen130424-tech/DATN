package com.example.bangiay.service.tryon;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandler;
import java.net.http.HttpResponse.BodyHandlers;
import java.time.Duration;
import java.util.Base64;
import java.util.List;

import static com.example.bangiay.service.tryon.TryOnUtils.containsAny;
import static com.example.bangiay.service.tryon.TryOnUtils.truncate;

/**
 * Provider tạo ảnh thử giày bằng <b>fal.ai</b> (Queue REST API).
 *
 * <h3>Vì sao dùng model "edit đa ảnh" mà không dùng IDM-VTON / CatVTON?</h3>
 * IDM-VTON, CatVTON, FASHN... là model thử QUẦN ÁO (áo, quần, váy): chúng tự tạo mặt nạ vùng thân/chân
 * và không có khái niệm "giày". Với giày cần model chỉnh sửa ảnh nhận NHIỀU ảnh đầu vào
 * (ảnh người + ảnh giày) và làm theo chỉ dẫn, vd {@code fal-ai/nano-banana/edit}.
 * Danh sách model cấu hình ở {@code tryon.fal.models}.
 *
 * <h3>Luồng gọi (Queue API)</h3>
 * <ol>
 *   <li>POST {@code {baseUrl}/{modelId}} với body JSON = input của model -> nhận {@code status_url},
 *       {@code response_url}, {@code cancel_url}.</li>
 *   <li>Poll {@code status_url} đến khi {@code status = COMPLETED}
 *       (COMPLETED mà có trường {@code error} nghĩa là request THẤT BẠI).</li>
 *   <li>GET {@code response_url} -> {@code images[0].url}.</li>
 *   <li>Tải ảnh từ URL đó về, trả bytes cho service.</li>
 * </ol>
 * Dùng Queue thay vì {@code fal.run} (đồng bộ) vì request đồng bộ dễ đứt kết nối khi model chậm,
 * còn queue cho phép đặt timeout tổng và huỷ request khi quá hạn (không bị tính tiền oan).
 *
 * <p>Ảnh đầu vào gửi dạng data URI (base64), không cần upload riêng lên fal.
 */
@Component
public class FalTryOnProvider implements TryOnProvider {

    private static final Logger log = LoggerFactory.getLogger(FalTryOnProvider.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** Giới hạn dung lượng ảnh kết quả tải về (chống phản hồi bất thường). */
    private static final long MAX_RESULT_BYTES = 20L * 1024 * 1024;

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private final String apiKey;
    private final List<String> models;
    private final String baseUrl;
    private final Duration totalTimeout;
    private final long pollIntervalMs;

    public FalTryOnProvider(
            /* Key lấy từ biến môi trường FAL_KEY hoặc file .env (spring.config.import). */
            @Value("${FAL_KEY:}") String apiKey,
            /* Danh sách model, thử lần lượt từ trái sang phải. Chỉ model đầu tiên được dùng nếu nó chạy ổn. */
            @Value("${tryon.fal.models:fal-ai/nano-banana/edit}") String models,
            @Value("${tryon.fal.base-url:https://queue.fal.run}") String baseUrl,
            /* Tổng thời gian tối đa chờ MỘT model (giây), tính từ lúc gửi request. */
            @Value("${tryon.fal.timeout-seconds:120}") int timeoutSeconds,
            @Value("${tryon.fal.poll-interval-ms:1500}") long pollIntervalMs) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.models = TryOnUtils.splitCsv(models);
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.totalTimeout = Duration.ofSeconds(Math.max(10, timeoutSeconds));
        this.pollIntervalMs = Math.max(200, pollIntervalMs);
    }

    @Override
    public String name() {
        return "fal";
    }

    @Override
    public boolean isConfigured() {
        return !apiKey.isEmpty() && !models.isEmpty();
    }

    @Override
    public TryOnResult generate(TryOnRequest request) throws TryOnException {
        if (!isConfigured()) {
            throw new TryOnException(TryOnErrorCode.NOT_CONFIGURED,
                    "Chưa cấu hình FAL_KEY (hoặc tryon.fal.models rỗng).");
        }

        TryOnException last = null;
        for (String model : models) {
            try {
                return runModel(model, request);
            } catch (TryOnException e) {
                last = e;
                log.warn("[fal] Model {} thất bại ({}): {}", model, e.getCode(), e.getMessage());
                // Lỗi của ảnh người dùng, hoặc lỗi cả tài khoản (hết credit/sai key/rate limit)
                // -> đổi model cùng provider cũng vô ích, dừng luôn để service quyết định fallback.
                if (!e.getCode().isFallbackAllowed() || e.getCode().isProviderLevel()) {
                    throw e;
                }
                // Còn lại (timeout, 5xx, không có ảnh...) -> thử model kế tiếp trong danh sách.
            }
        }
        throw last != null ? last : new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Không có model fal nào chạy được.");
    }

    // ------------------------------------------------------------------
    // Gọi một model: submit -> poll -> lấy kết quả -> tải ảnh
    // ------------------------------------------------------------------

    private TryOnResult runModel(String model, TryOnRequest request) {
        long startNanos = System.nanoTime();

        // 1) Gửi request vào hàng đợi
        ObjectNode input = MAPPER.createObjectNode();
        input.put("prompt", request.prompt());
        ArrayNode imageUrls = input.putArray("image_urls");
        // Thứ tự quan trọng: Ảnh 1 = người dùng, Ảnh 2 = giày (prompt dựa vào thứ tự này).
        imageUrls.add(request.userImage().toDataUri());
        imageUrls.add(request.productImage().toDataUri());

        HttpRequest submitReq = HttpRequest.newBuilder(URI.create(baseUrl + "/" + model))
                .timeout(Duration.ofSeconds(60)) // upload 2 ảnh base64 có thể mất vài giây
                .header("Authorization", "Key " + apiKey)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(input.toString()))
                .build();

        HttpResponse<String> submitRes = send(submitReq, BodyHandlers.ofString());
        if (!is2xx(submitRes.statusCode())) {
            throw mapHttpError(submitRes.statusCode(), submitRes.body());
        }

        JsonNode submitted = parseJson(submitRes.body());
        String requestId = submitted.path("request_id").asText("?");
        String statusUrl = submitted.path("status_url").asText(null);
        String responseUrl = submitted.path("response_url").asText(null);
        String cancelUrl = submitted.path("cancel_url").asText(null);
        if (statusUrl == null || responseUrl == null) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                    "fal không trả status_url/response_url: " + truncate(submitRes.body(), 300));
        }
        log.info("[fal] Đã gửi request {} tới model {}", requestId, model);

        // 2) Poll trạng thái đến khi COMPLETED hoặc hết thời gian
        long deadline = System.nanoTime() + totalTimeout.toNanos();
        int consecutive5xx = 0;
        while (true) {
            if (System.nanoTime() > deadline) {
                cancelQuietly(cancelUrl);
                throw new TryOnException(TryOnErrorCode.TIMEOUT,
                        "fal quá " + totalTimeout.toSeconds() + "s chưa xong (request " + requestId + ", model " + model + ").");
            }

            HttpResponse<String> statusRes = send(getRequest(statusUrl, Duration.ofSeconds(20)), BodyHandlers.ofString());
            int sc = statusRes.statusCode();
            if (!is2xx(sc)) {
                // Lỗi 5xx thoáng qua khi poll: cho phép lặp lại tối đa 3 lần liên tiếp.
                if (sc >= 500 && ++consecutive5xx < 3) {
                    sleep(pollIntervalMs);
                    continue;
                }
                throw mapHttpError(sc, statusRes.body());
            }
            consecutive5xx = 0;

            JsonNode status = parseJson(statusRes.body());
            String state = status.path("status").asText("");
            if ("COMPLETED".equals(state)) {
                // COMPLETED nhưng có "error" => request thất bại (vd vi phạm content policy).
                if (status.hasNonNull("error")) {
                    throw mapFalError(status.path("error").asText(), status.path("error_type").asText(""));
                }
                break;
            }
            // IN_QUEUE / IN_PROGRESS / trạng thái lạ: tiếp tục chờ
            sleep(pollIntervalMs);
        }

        // 3) Lấy kết quả
        HttpResponse<String> resultRes = send(getRequest(responseUrl, Duration.ofSeconds(30)), BodyHandlers.ofString());
        if (!is2xx(resultRes.statusCode())) {
            throw mapHttpError(resultRes.statusCode(), resultRes.body());
        }
        JsonNode out = parseJson(resultRes.body());
        JsonNode first = out.path("images").path(0);
        String imageUrl = first.path("url").asText(null);
        if (imageUrl == null || imageUrl.isBlank()) {
            // Model đôi khi chỉ trả lời bằng chữ (từ chối / không hiểu) -> ghi lại để dễ debug.
            throw new TryOnException(TryOnErrorCode.NO_IMAGE,
                    "fal không trả ảnh. description=" + truncate(out.path("description").asText(""), 300));
        }

        // 4) Tải ảnh kết quả về
        TryOnImage image = downloadImage(imageUrl, first.path("content_type").asText(null));
        log.info("[fal] Xong request {} (model {}) trong {} ms", requestId, model,
                (System.nanoTime() - startNanos) / 1_000_000);
        return new TryOnResult(image, name(), model);
    }

    // ------------------------------------------------------------------
    // Tải ảnh kết quả
    // ------------------------------------------------------------------

    private TryOnImage downloadImage(String url, String declaredMime) {
        byte[] bytes;
        if (url.startsWith("data:")) {
            // Hiếm gặp (khi model trả data URI): "data:image/png;base64,XXXX"
            int comma = url.indexOf(',');
            if (comma < 0) {
                throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Data URI ảnh kết quả không hợp lệ.");
            }
            try {
                bytes = Base64.getDecoder().decode(url.substring(comma + 1));
            } catch (IllegalArgumentException e) {
                throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Base64 ảnh kết quả không hợp lệ.", e);
            }
        } else {
            // URL kết quả là CDN công khai của fal: KHÔNG gửi kèm Authorization (tránh lộ key ra ngoài).
            HttpResponse<byte[]> res = send(getRequestNoAuth(url, Duration.ofSeconds(60)), BodyHandlers.ofByteArray());
            if (!is2xx(res.statusCode())) {
                throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                        "Tải ảnh kết quả thất bại, HTTP " + res.statusCode());
            }
            bytes = res.body();
        }

        if (bytes == null || bytes.length == 0) {
            throw new TryOnException(TryOnErrorCode.NO_IMAGE, "Ảnh kết quả rỗng.");
        }
        if (bytes.length > MAX_RESULT_BYTES) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Ảnh kết quả quá lớn: " + bytes.length + " bytes.");
        }
        String mime = TryOnImage.sniffMime(bytes);
        if (mime == null) mime = (declaredMime != null && declaredMime.startsWith("image/")) ? declaredMime : "image/png";
        return new TryOnImage(bytes, mime);
    }

    // ------------------------------------------------------------------
    // Ánh xạ lỗi fal -> TryOnException
    // ------------------------------------------------------------------

    /**
     * Đổi lỗi HTTP của fal thành mã lỗi nội bộ.
     * fal không cố định định dạng thông báo lỗi nên phần nhận diện dựa trên từ khoá; nếu gặp lỗi mới
     * mà bị phân loại sai, xem log "[fal] Model ... thất bại" rồi bổ sung từ khoá ở đây.
     */
    TryOnException mapHttpError(int status, String body) {
        String detail = extractDetail(body);
        String msg = "fal HTTP " + status + ": " + detail;

        // Hết tiền: fal khoá tài khoản khi số dư không đủ (thường 403, "Exhausted balance"/"locked")
        if (status == 402 || (status == 403 && containsAny(body, "balance", "exhausted", "insufficient", "credit", "locked", "billing"))) {
            return new TryOnException(TryOnErrorCode.OUT_OF_CREDIT, msg + " -> nạp thêm credit tại fal.ai/dashboard/billing");
        }
        if (status == 401 || status == 403) {
            return new TryOnException(TryOnErrorCode.NOT_CONFIGURED, msg + " -> kiểm tra lại FAL_KEY");
        }
        if (status == 429) {
            return new TryOnException(TryOnErrorCode.RATE_LIMITED, msg);
        }
        if (status == 408 || status == 504) {
            return new TryOnException(TryOnErrorCode.TIMEOUT, msg);
        }
        if (isContentOrImageProblem(body)) {
            return new TryOnException(TryOnErrorCode.IMAGE_REJECTED, msg);
        }
        return new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, msg);
    }

    /** Lỗi báo qua status COMPLETED + trường error / error_type. */
    TryOnException mapFalError(String error, String errorType) {
        String all = errorType + " " + error;
        String msg = "fal báo lỗi: [" + errorType + "] " + truncate(error, 300);
        if (containsAny(all, "balance", "exhausted", "insufficient credit")) {
            return new TryOnException(TryOnErrorCode.OUT_OF_CREDIT, msg);
        }
        if (isContentOrImageProblem(all)) {
            return new TryOnException(TryOnErrorCode.IMAGE_REJECTED, msg);
        }
        return new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, msg);
    }

    /** Lỗi do nội dung/chất lượng ảnh người dùng (không đáng thử lại bằng provider khác). */
    private static boolean isContentOrImageProblem(String text) {
        return containsAny(text,
                "content_policy", "content policy", "safety", "nsfw", "flagged",
                "image_too_small", "image_too_large", "image_load_error", "unsupported image");
    }

    /** Lấy câu mô tả lỗi gọn từ body JSON của fal ({@code detail} có thể là chuỗi hoặc mảng). */
    static String extractDetail(String body) {
        if (body == null || body.isBlank()) return "";
        try {
            JsonNode n = MAPPER.readTree(body);
            JsonNode d = n.path("detail");
            if (d.isTextual()) return truncate(d.asText(), 400);
            if (d.isArray() && d.size() > 0) {
                StringBuilder sb = new StringBuilder();
                for (JsonNode item : d) {
                    if (sb.length() > 0) sb.append("; ");
                    String type = item.path("type").asText("");
                    String msg = item.isTextual() ? item.asText() : item.path("msg").asText(item.toString());
                    sb.append(type.isEmpty() ? msg : type + ": " + msg);
                }
                return truncate(sb.toString(), 400);
            }
            if (n.hasNonNull("error")) return truncate(n.get("error").asText(), 400);
            if (n.hasNonNull("message")) return truncate(n.get("message").asText(), 400);
        } catch (IOException ignored) {
            // body không phải JSON -> trả nguyên văn bên dưới
        }
        return truncate(body, 400);
    }

    // ------------------------------------------------------------------
    // Hàm HTTP nhỏ dùng nội bộ
    // ------------------------------------------------------------------

    private HttpRequest getRequest(String url, Duration timeout) {
        return HttpRequest.newBuilder(URI.create(url))
                .timeout(timeout)
                .header("Authorization", "Key " + apiKey)
                .header("Accept", "application/json")
                .GET()
                .build();
    }

    private static HttpRequest getRequestNoAuth(String url, Duration timeout) {
        return HttpRequest.newBuilder(URI.create(url)).timeout(timeout).GET().build();
    }

    /** Huỷ request đang chờ (best-effort): lỗi khi huỷ không quan trọng nên chỉ ghi log. */
    private void cancelQuietly(String cancelUrl) {
        if (cancelUrl == null) return;
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(cancelUrl))
                    .timeout(Duration.ofSeconds(10))
                    .header("Authorization", "Key " + apiKey)
                    .PUT(HttpRequest.BodyPublishers.noBody())
                    .build();
            http.send(req, BodyHandlers.discarding());
        } catch (Exception e) {
            if (e instanceof InterruptedException) Thread.currentThread().interrupt();
            log.debug("[fal] Không huỷ được request: {}", e.getMessage());
        }
    }

    /** Gửi request và đổi các lỗi mạng thành TryOnException (timeout / mất kết nối). */
    private <T> HttpResponse<T> send(HttpRequest req, BodyHandler<T> handler) {
        try {
            return http.send(req, handler);
        } catch (java.net.http.HttpTimeoutException e) {
            throw new TryOnException(TryOnErrorCode.TIMEOUT, "Hết thời gian chờ khi gọi " + req.uri().getHost(), e);
        } catch (IOException e) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                    "Không kết nối được tới " + req.uri().getHost() + ": " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Request bị ngắt giữa chừng.", e);
        }
    }

    private static JsonNode parseJson(String body) {
        try {
            return MAPPER.readTree(body);
        } catch (IOException e) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR,
                    "Phản hồi fal không phải JSON hợp lệ: " + truncate(body, 200), e);
        }
    }

    private static boolean is2xx(int status) {
        return status >= 200 && status < 300;
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Request bị ngắt giữa chừng.", e);
        }
    }
}
