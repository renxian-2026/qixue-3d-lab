package com.qixue.lab.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * 静态资源托管：把前端站点（index.html、courses/、covers/）与本后端同源托管在 8080，
 * 这样课件 iframe 内的埋点脚本可以直接同源调用 /api，无需处理跨域。
 * 站点目录 = backend 的上一级目录（可用环境变量 SITE_DIR 覆盖）。
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String siteDir = System.getenv().getOrDefault("SITE_DIR", "../");
        Path site = Paths.get(siteDir).toAbsolutePath().normalize();
        registry.addResourceHandler("/**")
                .addResourceLocations("file:" + site.toString().replace('\\', '/') + "/");
    }
}
