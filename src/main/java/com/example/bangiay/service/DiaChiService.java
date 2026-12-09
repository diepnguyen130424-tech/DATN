package com.example.bangiay.service;

import com.example.bangiay.entity.DiaChi;
import com.example.bangiay.repository.DiaChiRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;

@Service
@RequiredArgsConstructor
public class    DiaChiService {

    private final DiaChiRepository diaChiRepository;
    private final ShippingService shippingService;

    public List<DiaChi> getByKhachHangId(Long khachHangId) {
        return diaChiRepository.findSoDiaChi(khachHangId);
    }

    public DiaChi getById(Long id) {
        return diaChiRepository.findById(id)
                .orElseThrow(() ->
                        new RuntimeException("Không tìm thấy địa chỉ"));
    }

    public DiaChi save(DiaChi diaChi) {
        // Phí ship luôn do server tính theo khoảng cách, không tin giá trị client gửi lên
        diaChi.setPhiShip(shippingService.tinhPhi(diaChi.getDiaChi()).getPhiShip());
        if (Boolean.TRUE.equals(diaChi.getMacDinh()) && diaChi.getKhachHang() != null && diaChi.getKhachHang().getId() != null) {
            diaChiRepository.findByKhachHang_Id(diaChi.getKhachHang().getId()).forEach(a -> { a.setMacDinh(false); diaChiRepository.save(a); });
        }
        if (diaChi.getMacDinh() == null) diaChi.setMacDinh(false);
        return diaChiRepository.save(diaChi);
    }

    public DiaChi update(Long id, DiaChi diaChi) {

        DiaChi existing = getById(id);

        existing.setTenNguoiNhan(diaChi.getTenNguoiNhan());
        existing.setSoDienThoai(diaChi.getSoDienThoai());
        existing.setDiaChi(diaChi.getDiaChi());
        existing.setPhiShip(shippingService.tinhPhi(diaChi.getDiaChi()).getPhiShip());
        if (Boolean.TRUE.equals(diaChi.getMacDinh())) {
            diaChiRepository.findByKhachHang_Id(existing.getKhachHang().getId()).forEach(a -> { a.setMacDinh(false); diaChiRepository.save(a); });
        }
        existing.setMacDinh(diaChi.getMacDinh() != null && diaChi.getMacDinh());
        return diaChiRepository.save(existing);
    }

    public void delete(Long id) {
        DiaChi dc = diaChiRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy địa chỉ"));

        // Bản sao địa chỉ của đơn hàng phải giữ lại để hóa đơn còn thông tin giao hàng
        if (diaChiRepository.daGanHoaDon(id)) {
            throw new IllegalStateException("Địa chỉ này thuộc một đơn hàng nên không thể xóa.");
        }

        Long khId = dc.getKhachHang() != null ? dc.getKhachHang().getId() : null;
        boolean laMacDinh = Boolean.TRUE.equals(dc.getMacDinh());
        diaChiRepository.deleteById(id);

        // Xóa địa chỉ mặc định -> tự đặt địa chỉ mới nhất còn lại làm mặc định
        if (laMacDinh && khId != null) {
            List<DiaChi> conLai = diaChiRepository.findSoDiaChi(khId);
            if (!conLai.isEmpty()) {
                DiaChi dau = conLai.get(0);
                dau.setMacDinh(true);
                diaChiRepository.save(dau);
            }
        }
    }
}