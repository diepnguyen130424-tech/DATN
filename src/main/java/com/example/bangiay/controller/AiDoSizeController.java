package com.example.bangiay.controller;

import com.example.bangiay.service.AiDoSizeService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.Map;

@RestController
@RequestMapping("/api/ai-size")
public class AiDoSizeController {

    private static final Logger log = LoggerFactory.getLogger(AiDoSizeController.class);
    private final AiDoSizeService aiDoSizeService;

    public AiDoSizeController(AiDoSizeService aiDoSizeService) {
        this.aiDoSizeService = aiDoSizeService;
    }

    @PostMapping(value = "/analyze", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> analyze(@RequestParam("file") MultipartFile file) {
        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "Vui lòng chọn ảnh bàn chân."));
        }
        if (file.getSize() > 5L * 1024 * 1024) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "Ảnh tối đa 5MB. Vui lòng chọn ảnh nhỏ hơn."));
        }

        String contentType = file.getContentType();
        if (contentType == null || !(
                contentType.equalsIgnoreCase("image/jpeg")
                        || contentType.equalsIgnoreCase("image/png")
                        || contentType.equalsIgnoreCase("image/webp"))) {
            return ResponseEntity.badRequest().body(Map.of("success", false, "message", "Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP."));
        }

        try {
            return ResponseEntity.ok(aiDoSizeService.analyze(file.getBytes(), contentType));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.unprocessableEntity().body(Map.of(
                    "success", false, "message", ex.getMessage() == null ? "Ảnh chưa phù hợp." : ex.getMessage()));
        } catch (Exception ex) {
            log.error("Lỗi phân tích ảnh AI đo size", ex);
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY).body(Map.of(
                    "success", false, "message", "AI hiện chưa xử lý được ảnh. Vui lòng thử lại sau hoặc dùng chức năng nhập số đo."));
        }
    }
}
