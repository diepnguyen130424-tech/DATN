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
import java.time.Duration;
import java.util.Base64;
import java.util.List;

import static com.example.bangiay.service.tryon.TryOnUtils.containsAny;
import static com.example.bangiay.service.tryon.TryOnUtils.truncate;

/**
 * Provider DỰ PHÒNG: gọi trực tiếp Google Gemini (model sinh ảnh {@code gemini-*-image}).
 *
 * <p>Chuyển từ code cũ của {@code AiTryOnService}. Lưu ý: model sinh ảnh của Gemini KHÔNG có gói miễn phí
 * (limit: 0), nên chỉ chạy được khi project Google AI Studio đã bật thanh toán. Provider này chỉ được dùng khi
 * có {@code GEMINI_API_KEY} và đứng sau fal trong {@code tryon.providers}.
 */
@Component
public class GeminiTryOnProvider implements TryOnProvider {

    private static final Logger log = LoggerFactory.getLogger(GeminiTryOnProvider.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .build();

    private final String apiKey;
    private final List<String> models;
    private final String baseUrl;
    private final Duration requestTimeout;

    public GeminiTryOnProvider(
            @Value("${GEMINI_API_KEY:}") String apiKey,
            /* Danh sách model thử lần lượt. Có thể thêm "gemini-3.1-flash-image" nếu key của bạn dùng được. */
            @Value("${tryon.gemini.models:gemini-2.5-flash-image}") String models,
            @Value("${tryon.gemini.base-url:https://generativelanguage.googleapis.com/v1beta/models/}") String baseUrl,
            @Value("${tryon.gemini.timeout-seconds:90}") int timeoutSeconds) {
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.models = TryOnUtils.splitCsv(models);
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl : baseUrl + "/";
        this.requestTimeout = Duration.ofSeconds(Math.max(10, timeoutSeconds));
    }

    @Override
    public String name() {
        return "gemini";
    }

    @Override
    public boolean isConfigured() {
        return !apiKey.isEmpty() && !models.isEmpty();
    }

    @Override
    public TryOnResult generate(TryOnRequest request) throws TryOnException {
        if (!isConfigured()) {
            throw new TryOnException(TryOnErrorCode.NOT_CONFIGURED, "Chưa cấu hình GEMINI_API_KEY.");
        }
        TryOnException last = null;
        for (String model : models) {
            try {
                return callModel(model, request);
            } catch (TryOnException e) {
                last = e;
                log.warn("[gemini] Model {} thất bại ({}): {}", model, e.getCode(), e.getMessage());
                if (!e.getCode().isFallbackAllowed() || e.getCode().isProviderLevel()) {
                    throw e;
                }
            }
        }
        throw last != null ? last : new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Không có model Gemini nào chạy được.");
    }

    private TryOnResult callModel(String model, TryOnRequest request) {
        // Body multimodal: text + 2 ảnh inline (Ảnh 1 = người dùng, Ảnh 2 = giày)
        ObjectNode body = MAPPER.createObjectNode();
        ArrayNode parts = body.putArray("contents").addObject().put("role", "user").putArray("parts");
        parts.addObject().put("text", request.prompt());
        addInlineImage(parts, request.userImage());
        addInlineImage(parts, request.productImage());
        // Model sinh ảnh cần khai báo responseModalities để trả về ảnh
        ObjectNode gen = body.putObject("generationConfig");
        gen.putArray("responseModalities").add("TEXT").add("IMAGE");
        gen.put("temperature", 0.4);

        HttpRequest req = HttpRequest.newBuilder(URI.create(baseUrl + model + ":generateContent"))
                .timeout(requestTimeout)
                .header("x-goog-api-key", apiKey)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
                .build();

        HttpResponse<String> res;
        try {
            res = http.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (java.net.http.HttpTimeoutException e) {
            throw new TryOnException(TryOnErrorCode.TIMEOUT, "Gemini quá thời gian chờ.", e);
        } catch (IOException e) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Không kết nối được Gemini: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Request Gemini bị ngắt.", e);
        }

        if (res.statusCode() / 100 != 2) {
            throw mapHttpError(res.statusCode(), res.body());
        }
        return parseResponse(model, res.body());
    }

    private static void addInlineImage(ArrayNode parts, TryOnImage image) {
        ObjectNode inline = parts.addObject().putObject("inline_data");
        inline.put("mime_type", image.mimeType());
        inline.put("data", image.toBase64());
    }

    private TryOnResult parseResponse(String model, String json) {
        JsonNode root;
        try {
            root = MAPPER.readTree(json);
        } catch (IOException e) {
            throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Phản hồi Gemini không phải JSON: " + truncate(json, 200), e);
        }

        // Prompt bị chặn ngay từ đầu (safety)
        if (root.path("promptFeedback").hasNonNull("blockReason")) {
            throw new TryOnException(TryOnErrorCode.IMAGE_REJECTED,
                    "Gemini chặn prompt/ảnh: " + root.path("promptFeedback").path("blockReason").asText());
        }

        JsonNode candidate = root.path("candidates").path(0);
        String finishReason = candidate.path("finishReason").asText("");
        if (containsAny(finishReason, "SAFETY", "PROHIBITED", "BLOCKLIST", "IMAGE_SAFETY")) {
            throw new TryOnException(TryOnErrorCode.IMAGE_REJECTED, "Gemini dừng vì lý do an toàn: " + finishReason);
        }

        JsonNode parts = candidate.path("content").path("parts");
        if (parts.isArray()) {
            for (JsonNode part : parts) {
                // API có thể trả inlineData (camelCase) hoặc inline_data (snake_case)
                JsonNode inline = part.has("inlineData") ? part.get("inlineData") : part.get("inline_data");
                if (inline != null && inline.hasNonNull("data")) {
                    byte[] bytes;
                    try {
                        bytes = Base64.getDecoder().decode(inline.get("data").asText());
                    } catch (IllegalArgumentException e) {
                        throw new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, "Base64 ảnh từ Gemini không hợp lệ.", e);
                    }
                    String mime = inline.has("mimeType") ? inline.get("mimeType").asText()
                            : inline.path("mime_type").asText("");
                    String sniffed = TryOnImage.sniffMime(bytes);
                    if (sniffed != null) mime = sniffed;
                    if (mime.isBlank()) mime = "image/png";
                    return new TryOnResult(new TryOnImage(bytes, mime), name(), model);
                }
            }
        }

        // Model chỉ trả chữ -> ghi lại nội dung để biết lý do
        String text = parts.path(0).path("text").asText("");
        throw new TryOnException(TryOnErrorCode.NO_IMAGE, "Gemini không sinh ảnh. Text: " + truncate(text, 300));
    }

    /** Ánh xạ lỗi HTTP của Gemini sang mã lỗi nội bộ. */
    TryOnException mapHttpError(int status, String body) {
        String detail = truncate(body, 400);
        String msg = "Gemini HTTP " + status + ": " + detail;

        if (status == 429) {
            // "limit: 0" = model này không có free tier cho key hiện tại (chưa bật thanh toán)
            if (containsAny(body, "limit: 0", "free_tier", "billing", "quota")) {
                return new TryOnException(TryOnErrorCode.OUT_OF_CREDIT,
                        msg + " -> model sinh ảnh của Gemini không có gói miễn phí, cần bật thanh toán cho project.");
            }
            return new TryOnException(TryOnErrorCode.RATE_LIMITED, msg);
        }
        if (status == 401 || status == 403 || (status == 400 && containsAny(body, "API key not valid", "API_KEY_INVALID"))) {
            return new TryOnException(TryOnErrorCode.NOT_CONFIGURED, msg + " -> kiểm tra GEMINI_API_KEY");
        }
        if (status == 408 || status == 504) {
            return new TryOnException(TryOnErrorCode.TIMEOUT, msg);
        }
        // 404 (model không tồn tại), 400 khác, 5xx...: thử model kế tiếp rồi mới bỏ cuộc
        return new TryOnException(TryOnErrorCode.UPSTREAM_ERROR, msg);
    }
}
