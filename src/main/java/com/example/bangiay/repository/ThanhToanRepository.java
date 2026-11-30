package com.example.bangiay.repository;

import com.example.bangiay.dto.ThanhToanDanhSachDTO;
import com.example.bangiay.entity.ThanhToan;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface ThanhToanRepository extends JpaRepository<ThanhToan, Long> {

    List<ThanhToan> findByHoaDon_Id(Long hoaDonId);

    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = "hoaDon")
    List<ThanhToan> findByHoaDon_IdIn(List<Long> hoaDonIds);

    @Query("""
            SELECT new com.example.bangiay.dto.ThanhToanDanhSachDTO(
                t.id, t.hoaDon.id, t.phuongThuc, t.soTien,
                t.trangThai, t.maGiaoDich, t.ngayThanhToan
            )
            FROM ThanhToan t
            ORDER BY t.id DESC
            """)
    List<ThanhToanDanhSachDTO> findAllForAdminList();
}
