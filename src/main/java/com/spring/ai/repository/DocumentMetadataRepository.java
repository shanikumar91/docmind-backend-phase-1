package com.spring.ai.repository;

import com.spring.ai.entity.DocumentMetadata;
import com.spring.ai.entity.DocumentStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.UUID;
@Repository
public interface DocumentMetadataRepository extends JpaRepository<DocumentMetadata , UUID> {
    List<DocumentMetadata> findByStatus(DocumentStatus status);
    List<DocumentMetadata> findAllByOrderByCreatedAtDesc();
}
