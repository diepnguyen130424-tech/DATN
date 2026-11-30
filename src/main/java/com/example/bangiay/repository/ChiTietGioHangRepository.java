package com.example.bangiay.repository;

import com.example.bangiay.entity.ChiTietGioHang;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface ChiTietGioHangRepository extends JpaRepository<ChiTietGioHang, Long> {

    /** Nạp sẵn biến thể + sản phẩm + màu + size trong 1 truy vấn (không còn N+1 khi mở giỏ hàng). */
    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {
            "sanPhamChiTiet", "sanPhamChiTiet.sanPham", "sanPhamChiTiet.sanPham.thuongHieu",
            "sanPhamChiTiet.sanPham.danhMuc", "sanPhamChiTiet.mauSac", "sanPhamChiTiet.kichCo"})
    List<ChiTietGioHang> findByGioHang_Id(Long gioHangId);

    Optional<ChiTietGioHang> findByGioHang_IdAndSanPhamChiTiet_Id(
            Long gioHangId,
            Long sanPhamChiTietId
    );
}
