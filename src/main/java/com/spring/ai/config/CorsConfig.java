package com.spring.ai.config;

import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@RequiredArgsConstructor
public class CorsConfig implements WebMvcConfigurer {
    private final AppProperties appProperties;

    @Override
    public void addCorsMappings(CorsRegistry registry){
        String[] allowedOrigins = splitAndTrim(appProperties.getCors().getAllowedOrigins());
        String[] allowedMethods = splitAndTrim(appProperties.getCors().getAllowedMethods());
        String[] allowedHeaders = splitAndTrim(appProperties.getCors().getAllowedHeaders());

        registry.addMapping("/api/**")
                // Patterns permit the configured wildcard development default while
                // remaining compatible with credentialed browser requests.
                .allowedOriginPatterns(allowedOrigins)
                .allowedMethods(allowedMethods)
                .allowedHeaders(allowedHeaders)
                .allowCredentials(true);
    }

    private String[] splitAndTrim(String value) {
        return value == null || value.isBlank()
                ? new String[0]
                : java.util.Arrays.stream(value.split(","))
                    .map(String::trim)
                    .filter(origin -> !origin.isEmpty())
                    .toArray(String[]::new);
    }


}
