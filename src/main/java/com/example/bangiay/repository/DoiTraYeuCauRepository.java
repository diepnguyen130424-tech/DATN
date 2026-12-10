package com.example.bangiay.repository;

import com.example.bangiay.entity.DoiTraYeuCau;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.Lock;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import java.util.List;

public interface DoiTraYeuCauRepository extends JpaRepository<DoiTraYeuCau, Long> {
    @EntityGraph(attributePaths = {"hoaDon", "hoaDon.khachHang", "sanPhamTra", "sanPhamTra.chiTietHoaDon", "sanPhamTra.chiTietHoaDon.sanPhamChiTiet"})
    List<DoiTraYeuCau> findAllByOrderByNgayTaoDesc();

    @EntityGraph(attributePaths = {"hoaDon", "hoaDon.khachHang", "sanPhamTra", "sanPhamTra.chiTietHoaDon", "sanPhamTra.chiTietHoaDon.sanPhamChiTiet"})
    Optional<DoiTraYeuCau> findDetailedById(Long id);
    List<DoiTraYeuCau> findByHoaDon_KhachHang_IdOrderByNgayTaoDesc(Long khachHangId);
    boolean existsByHoaDon_IdAndTrangThaiNot(Long hoaDonId, String trangThai);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<DoiTraYeuCau> findWithLockById(Long id);
}
