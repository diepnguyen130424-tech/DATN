package com.example.bangiay.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

@Service
public class AiDoSizeService {

    private static final String GEMINI_URL =
            "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={key}";

    private final RestClient restClient;
    private final ObjectMapper objectMapper;
    private final String apiKey;
    private final String model;

    public AiDoSizeService(
            ObjectMapper objectMapper,
            @Value("${gemini.api-key:}") String apiKey,
            @Value("${gemini.model:gemini-3.8-flash}") String model) {
        this.restClient = RestClient.create();
        this.objectMapper = objectMapper;
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.model = model == null || model.isBlank() ? "gemini-3.8-flash" : model.trim();
    }

    public Map<String, Object> analyze(byte[] imageBytes, String mimeType) throws Exception {
        if (imageBytes == null || imageBytes.length == 0) {
            throw new IllegalArgumentException("Ảnh tải lên đang trống.");
        }
        if (apiKey.isBlank()) {
            throw new IllegalArgumentException(
                    "Backend chưa được cấu hình GEMINI_API_KEY. Hãy thêm API key vào Environment variables của cấu hình chạy Spring Boot.");
        }
        if (mimeType == null || !(mimeType.equalsIgnoreCase("image/jpeg")
                || mimeType.equalsIgnoreCase("image/png")
                || mimeType.equalsIgnoreCase("image/webp"))) {
            throw new IllegalArgumentException("Vui lòng chọn ảnh JPG, PNG hoặc WEBP.");
        }

        String prompt = """
                Bạn là trợ lý tư vấn size giày. Hãy nhìn ảnh và ƯỚC LƯỢNG, không tuyên bố đo chính xác.
                Ảnh có thể chụp bàn chân trên nền bất kỳ và không có vật chuẩn, vì vậy không thể suy ra centimet
                chính xác. Hãy dùng hình dáng và tỷ lệ tương đối nhìn thấy để đưa ra một size giày tham khảo.

                Chỉ nhận xét MỘT bàn chân trần. Nếu không thấy rõ bàn chân, ảnh bị cắt mất phần gót/ngón,
                có nhiều bàn chân hoặc ảnh không phù hợp thì footDetected=false và các trường size để null.

                Bảng size cửa hàng:
                - size 39: chiều dài chân tham khảo 24.0-24.6 cm
                - size 40: 24.7-25.3 cm
                - size 41: 25.4-26.0 cm
                - size 42: 26.1-26.7 cm
                - size 43: 26.8-27.4 cm
                - size 44: 27.5-28.2 cm

                Trả về DUY NHẤT JSON hợp lệ, không markdown, theo cấu trúc:
                {"footDetected":true,"estimatedLengthCm":25.0,"recommendedSize":"40",
                 "sizeRange":"39-40","confidence":"Thấp","reason":"..."}
                estimatedLengthCm chỉ là con số ước lượng hình ảnh, có thể null. recommendedSize chỉ được là
                một trong 39,40,41,42,43,44 hoặc null. sizeRange là một khoảng size gần kề như 39-40.
                confidence chỉ dùng Thấp hoặc Trung bình; không được tự ghi Cao vì ảnh không có vật chuẩn.
                reason ngắn gọn bằng tiếng Việt. Không suy đoán tuổi, giới tính hoặc đặc điểm cá nhân.
                """;

        Map<String, Object> imagePart = Map.of("inlineData", Map.of(
                "mimeType", mimeType,
                "data", Base64.getEncoder().encodeToString(imageBytes)));
        Map<String, Object> textPart = Map.of("text", prompt);
        Map<String, Object> request = Map.of(
                "contents", new Object[]{Map.of("parts", new Object[]{textPart, imagePart})},
                "generationConfig", Map.of(
                        "temperature", 0.1,
                        "responseMimeType", "application/json",
                        "maxOutputTokens", 400));

        JsonNode response;
        try {
            response = restClient.post()
                    .uri(GEMINI_URL, model, apiKey)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(request)
                    .retrieve()
                    .body(JsonNode.class);
        } catch (RestClientResponseException ex) {
            String details = ex.getResponseBodyAsString();
            if (ex.getStatusCode().value() == 400 || ex.getStatusCode().value() == 404) {
                throw new IllegalArgumentException("Gemini từ chối yêu cầu hoặc tên model không hợp lệ. Kiểm tra GEMINI_MODEL và API key. Chi tiết: "
                        + shorten(details, 280));
            }
            if (ex.getStatusCode().value() == 401 || ex.getStatusCode().value() == 403) {
                throw new IllegalArgumentException("API key Gemini không hợp lệ hoặc chưa được cấp quyền. Hãy kiểm tra GEMINI_API_KEY.");
            }
            if (ex.getStatusCode().value() == 429) {
                throw new IllegalArgumentException("Gemini đang giới hạn lượt gọi hoặc đã hết quota. Vui lòng đợi rồi thử lại.");
            }
            throw new IllegalArgumentException("Gemini đang gặp lỗi HTTP " + ex.getStatusCode().value()
                    + ". Vui lòng thử lại sau.");
        }

        JsonNode parts = response == null ? null : response.path("candidates").path(0).path("content").path("parts");
        String jsonText = "";
        if (parts != null && parts.isArray()) {
            for (JsonNode part : parts) {
                if (part.hasNonNull("text")) {
                    jsonText += part.get("text").asText();
                }
            }
        }
        if (jsonText.isBlank()) {
            throw new IllegalArgumentException("AI không trả về kết quả. Hãy thử ảnh khác rõ hơn.");
        }

        JsonNode parsed;
        try {
            parsed = objectMapper.readTree(stripJsonFence(jsonText));
        } catch (Exception ex) {
            throw new IllegalArgumentException("AI trả về kết quả không đọc được. Vui lòng thử lại.");
        }

        boolean footDetected = parsed.path("footDetected").asBoolean(false);
        String size = parsed.path("recommendedSize").isNull()
                ? "" : parsed.path("recommendedSize").asText("").trim();
        if (!footDetected || !isSupportedSize(size)) {
            throw new IllegalArgumentException("AI chưa nhận diện rõ bàn chân hoặc chưa thể ước lượng size. Hãy chụp trọn bàn chân từ trên xuống và thử lại.");
        }

        Double length = null;
        JsonNode lengthNode = parsed.get("estimatedLengthCm");
        if (lengthNode != null && lengthNode.isNumber()) {
            double value = lengthNode.asDouble();
            if (Double.isFinite(value) && value >= 17.0 && value <= 33.0) {
                length = Math.round(value * 10.0) / 10.0;
            }
        }

        String confidence = parsed.path("confidence").asText("Thấp");
        if (!confidence.equalsIgnoreCase("Trung bình")) confidence = "Thấp";

        Map<String, Object> output = new LinkedHashMap<>();
        output.put("success", true);
        output.put("estimatedLengthCm", length);
        output.put("recommendedSize", size);
        output.put("sizeRange", parsed.path("sizeRange").asText(size));
        output.put("confidence", confidence);
        output.put("reason", parsed.path("reason").asText("AI đã phân tích hình ảnh và đưa ra size tham khảo."));
        output.put("measurementMode", "GEMINI_IMAGE_ESTIMATE");
        output.put("measurementNote", "Ước lượng từ ảnh 2D không có vật chuẩn; không phải phép đo kích thước thực tế.");
        return output;
    }

    private boolean isSupportedSize(String size) {
        return size.equals("39") || size.equals("40") || size.equals("41")
                || size.equals("42") || size.equals("43") || size.equals("44");
    }

    private String stripJsonFence(String value) {
        String text = value.trim();
        if (text.startsWith("```")) {
            text = text.replaceFirst("^```(?:json)?\\s*", "");
            text = text.replaceFirst("\\s*```$", "");
        }
        return text.trim();
    }

    private String shorten(String value, int max) {
        if (value == null) return "";
        String compact = value.replaceAll("\\s+", " ").trim();
        return compact.length() <= max ? compact : compact.substring(0, max) + "...";
    }
}
