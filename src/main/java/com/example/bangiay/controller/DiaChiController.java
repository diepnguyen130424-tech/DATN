package com.example.bangiay.controller;

import com.example.bangiay.entity.DiaChi;
import com.example.bangiay.service.DiaChiService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/dia-chi")
@RequiredArgsConstructor
@CrossOrigin(origins = {
        "http://localhost:5173",
        "http://localhost:5174"
})
public class DiaChiController {

    private final DiaChiService diaChiService;

    @GetMapping("/khach-hang/{khachHangId}")
    public ResponseEntity<List<DiaChi>> getByKhachHangId(
            @PathVariable Long khachHangId) {

        return ResponseEntity.ok(
                diaChiService.getByKhachHangId(khachHangId)
        );
    }

    @GetMapping("/{id}")
    public ResponseEntity<DiaChi> getById(
            @PathVariable Long id) {

        return ResponseEntity.ok(
                diaChiService.getById(id)
        );
    }

    @PostMapping
    public ResponseEntity<DiaChi> create(
            @RequestBody DiaChi diaChi) {

        return ResponseEntity.ok(
                diaChiService.save(diaChi)
        );
    }

    @PutMapping("/{id}")
    public ResponseEntity<DiaChi> update(
            @PathVariable Long id,
            @RequestBody DiaChi diaChi) {

        return ResponseEntity.ok(
                diaChiService.update(id, diaChi)
        );
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<?> delete(
            @PathVariable Long id) {

        try {
            diaChiService.delete(id);
            return ResponseEntity.noContent().build();
        } catch (IllegalStateException ex) {
            return ResponseEntity.status(409).body(ex.getMessage());
        } catch (RuntimeException ex) {
            return ResponseEntity.status(404).body(ex.getMessage());
        }
    }
}