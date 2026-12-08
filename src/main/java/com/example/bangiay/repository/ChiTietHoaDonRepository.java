package com.example.bangiay.repository;

import com.example.bangiay.entity.ChiTietHoaDon;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ChiTietHoaDonRepository extends JpaRepository<ChiTietHoaDon, Long> {

    List<ChiTietHoaDon> findByHoaDon_Id(Long hoaDonId);

    @EntityGraph(
            type = EntityGraph.EntityGraphType.LOAD,
            attributePaths = {
                    "sanPhamChiTiet",
                    "sanPhamChiTiet.sanPham",
                    "sanPhamChiTiet.sanPham.thuongHieu"
            }
    )
    List<ChiTietHoaDon> findByHoaDon_IdIn(List<Long> hoaDonIds);

    List<ChiTietHoaDon> findBySanPhamChiTiet_Id(Long sanPhamChiTietId);
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM ChiTietHoaDon c WHERE c.id = :id")
    Optional<ChiTietHoaDon> findByIdForUpdate(@Param("id") Long id);
}