package com.example.bangiay.service;

import com.example.bangiay.entity.MauSac;
import com.example.bangiay.repository.MauSacRepository;
import com.example.bangiay.repository.SanPhamChiTietRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
@RequiredArgsConstructor
public class MauSacService {

    private final MauSacRepository mauSacRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;

    public List<MauSac> getAll() {
        return mauSacRepository.findAll();
    }

    public MauSac getById(Long id) {
        return mauSacRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy màu sắc"));
    }

    public MauSac save(MauSac mauSac) {
        if (mauSac.getTrangThai() == null) {
            mauSac.setTrangThai("HOAT_DONG");
        }
        return mauSacRepository.save(mauSac);
    }

    /**
     * Màu chưa được dùng thì xóa vật lý. Nếu đã được gắn với biến thể sản phẩm,
     * chỉ chuyển sang NGUNG_HOAT_DONG để không phá khóa ngoại, tồn kho và lịch sử đơn hàng.
     * Màu ngừng hoạt động sẽ không còn được chọn khi tạo biến thể mới/bán hàng.
     * @return true nếu chuyển trạng thái; false nếu đã xóa vật lý.
     */
    @Transactional
    public boolean delete(Long id) {
        MauSac mauSac = mauSacRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy màu sắc"));

        if (sanPhamChiTietRepository.existsByMauSac_Id(id)) {
            mauSac.setTrangThai("NGUNG_HOAT_DONG");
            mauSacRepository.save(mauSac);
            return true;
        }

        mauSacRepository.delete(mauSac);
        return false;
    }
}
