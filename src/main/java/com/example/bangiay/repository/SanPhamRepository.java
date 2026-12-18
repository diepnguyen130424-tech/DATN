package com.example.bangiay.repository;

import com.example.bangiay.entity.SanPham;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface SanPhamRepository extends JpaRepository<SanPham, Long> {

    /** Lấy sản phẩm kèm danh mục + thương hiệu trong 1 truy vấn (tránh N+1 khi serialize JSON). */
    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {"danhMuc", "thuongHieu"})
    @Query("select s from SanPham s order by s.ngayTao desc nulls last, s.id desc")
    List<SanPham> findAllWithRelations();

    boolean existsByMaSanPham(String maSanPham);

    // Kiểm tra mã đã được sản phẩm khác sử dụng (không tính chính sản phẩm đang sửa).
    boolean existsByMaSanPhamAndIdNot(String maSanPham, Long id);

    @Query(value = "SELECT COALESCE(MAX(CAST(SUBSTRING(ma_san_pham FROM 2) AS BIGINT)), 0) " +
            "FROM san_pham WHERE ma_san_pham ~ '^N[0-9]+$'", nativeQuery = true)
    long findMaxMaSanPhamNumber();

    long countByDanhMuc_Id(Long danhMucId);

    long countByThuongHieu_Id(Long thuongHieuId);

    @Query("select s.danhMuc.id, count(s) from SanPham s " +
            "where s.danhMuc is not null group by s.danhMuc.id")
    List<Object[]> demSanPhamTheoDanhMuc();

    @Query("select s.thuongHieu.id, count(s) from SanPham s " +
            "where s.thuongHieu is not null group by s.thuongHieu.id")
    List<Object[]> demSanPhamTheoThuongHieu();
}
