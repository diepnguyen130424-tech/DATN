package com.example.bangiay.controller;

import com.example.bangiay.entity.MauSac;
import com.example.bangiay.service.MauSacService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/mau-sac")
@RequiredArgsConstructor
@CrossOrigin(origins = {"http://localhost:5173", "http://localhost:5174"})
public class MauSacController {

    private final MauSacService mauSacService;

    @GetMapping
    public ResponseEntity<List<MauSac>> getAll() {
        return ResponseEntity.ok(mauSacService.getAll());
    }

    @GetMapping("/{id}")
    public ResponseEntity<MauSac> getById(@PathVariable Long id) {
        return ResponseEntity.ok(mauSacService.getById(id));
    }

    @PostMapping
    public ResponseEntity<MauSac> create(@RequestBody MauSac mauSac) {
        return ResponseEntity.ok(mauSacService.save(mauSac));
    }

    @PutMapping("/{id}")
    public ResponseEntity<MauSac> update(
            @PathVariable Long id,
            @RequestBody MauSac mauSac) {

        mauSac.setId(id);
        return ResponseEntity.ok(mauSacService.save(mauSac));
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Map<String, Object>> delete(@PathVariable Long id) {
        boolean deactivated = mauSacService.delete(id);
        String message = deactivated
                ? "Màu đang được sử dụng nên đã chuyển sang Ngừng hoạt động. Màu này sẽ không còn xuất hiện khi tạo biến thể mới hoặc bán hàng."
                : "Đã xóa màu sắc thành công.";
        return ResponseEntity.ok(Map.of("deactivated", deactivated, "message", message));
    }
}
