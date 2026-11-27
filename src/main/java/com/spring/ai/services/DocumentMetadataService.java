package com.spring.ai.services;
import com.spring.ai.dto.DocumentMetadataDto;
import com.spring.ai.dto.DocumentResponseDto;
import com.spring.ai.entity.DocumentMetadata;
import com.spring.ai.entity.DocumentStatus;
import com.spring.ai.exception.DocumentProcessingException;
import com.spring.ai.exception.ResourceNotFoundException;
import com.spring.ai.repository.DocumentMetadataRepository;
import lombok.RequiredArgsConstructor;
import org.modelmapper.ModelMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class DocumentMetadataService {

    private final DocumentMetadataRepository documentMetadataRepository;
    private final DocumentParserService documentParserService;
    private final DocumentIngestionService documentIngestionService;
    private final ModelMapper modelMapper;
    private final JdbcTemplate jdbcTemplate;
    private static final Logger logger = LoggerFactory.getLogger(DocumentMetadataService.class);

//    method to upload and parse document
    public DocumentResponseDto uploadAndProcess(MultipartFile file){
        String fileName = file.getOriginalFilename() != null ? file.getOriginalFilename() : "document";
        String contentType = file.getContentType() != null ? file.getContentType() : "application/octet-stream";

//      document meta data create
        DocumentMetadata documentMetadata = DocumentMetadata
                .builder()
                .filename(fileName)
                .contentType(contentType)
                .status(DocumentStatus.UPLOADING)
                .fileSize(file.getSize())
                .createdAt(LocalDateTime.now())
                .build();
//      Save the document meta data
        documentMetadata = documentMetadataRepository.save(documentMetadata);
        List<Document> parsedDocs = null;
        int chunksCreated = 0;
        try{
            // parse the file
            parsedDocs = documentParserService.parse(file);

//      ingest service
             chunksCreated = documentIngestionService.ingest(documentMetadata , parsedDocs);
        }catch(DocumentProcessingException e){
            logger.info("Document metadata deleting due to fail processing");
            documentMetadataRepository.delete(documentMetadata);
            throw e;
        }

//        documentMetadata.setTotalChunks(chunksCreated);


        return DocumentResponseDto.builder()
                .id(documentMetadata.getId())
                .fileName(documentMetadata.getFilename())
                .fileSize(documentMetadata.getFileSize())
                .chunksCreated(chunksCreated)
                .status(documentMetadata.getStatus())
                .message("Document successfully processed and indexed")
                .build();
    }

    public List<DocumentResponseDto> uploadMultipleDocuments(List<MultipartFile> files) {
        List<DocumentResponseDto> responseDtos = new ArrayList<>();
        for(MultipartFile file : files) {
            DocumentResponseDto result = this.uploadAndProcess(file);
            responseDtos.add(result);
        }
        return responseDtos;
    }

    public List<DocumentMetadataDto> getAllDocuments() {
          List<DocumentMetadata> allDocuments = documentMetadataRepository.findAllByOrderByCreatedAtDesc();
         return  allDocuments.stream().map(documentMetadata -> modelMapper.map(documentMetadata, DocumentMetadataDto.class)).toList();
    }

    public DocumentMetadataDto getDocumentById(UUID id) {
           DocumentMetadata documentMetadata = documentMetadataRepository.findById(id).orElseThrow(()-> new ResourceNotFoundException("Document with given id not found !!"));
           return modelMapper.map(documentMetadata, DocumentMetadataDto.class);
    }

    public void deleteDocument(UUID id) {
        DocumentMetadata documentMetadata = documentMetadataRepository.findById(id).orElseThrow(()-> new ResourceNotFoundException("Document with given id not found !!"));
//       Delete the vector entries
        try{
            String deleteVectorsSql = "DELETE FROM vector_store WHERE metadata->>'documentId' = ?";
            int deletedCount = jdbcTemplate.update(deleteVectorsSql, id.toString());
            logger.info("Deleted {} vector chunks for document id {}", deletedCount, id);
        }catch (Exception e){
            logger.warn("cloud not delete vectors from vector store directory: {}",e.getMessage());
        }
        // Remove the document from the sidebar/listing source after its vector
        // chunks have been purged (or after logging a vector-store cleanup issue).
        documentMetadataRepository.delete(documentMetadata);
        logger.info("Deleted document metadata for document id {}", id);
    }
}
