#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>

static BOOL readExact(uint8_t *buf, size_t count) {
    size_t got = 0;
    while (got < count) {
        size_t n = fread(buf + got, 1, count - got, stdin);
        if (n == 0) return NO;
        got += n;
    }
    return YES;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc < 5) {
            fprintf(stderr, "Usage: mp4writer <output.mp4> <width> <height> <fps> [bitrate]\n");
            return 1;
        }

        NSString *outputPath = [NSString stringWithUTF8String:argv[1]];
        int width = atoi(argv[2]);
        int height = atoi(argv[3]);
        int32_t fps = (int32_t)atoi(argv[4]);
        int bitrate = argc >= 6 ? atoi(argv[5]) : 22000000;

        NSURL *outputURL = [NSURL fileURLWithPath:outputPath];
        [[NSFileManager defaultManager] removeItemAtURL:outputURL error:nil];

        NSError *err = nil;
        AVAssetWriter *writer = [AVAssetWriter assetWriterWithURL:outputURL fileType:AVFileTypeMPEG4 error:&err];
        if (!writer || err) {
            fprintf(stderr, "AVAssetWriter error: %s\n", [[err description] UTF8String]);
            return 1;
        }
        writer.shouldOptimizeForNetworkUse = YES;

        NSDictionary *videoSettings = @{
            AVVideoCodecKey: AVVideoCodecTypeH264,
            AVVideoWidthKey: @(width),
            AVVideoHeightKey: @(height),
            AVVideoCompressionPropertiesKey: @{
                AVVideoAverageBitRateKey: @(bitrate),
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                AVVideoMaxKeyFrameIntervalKey: @(fps),
                AVVideoAllowFrameReorderingKey: @NO
            }
        };

        AVAssetWriterInput *input = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo outputSettings:videoSettings];
        input.expectsMediaDataInRealTime = NO;

        NSDictionary *pbAttrs = @{
            (NSString *)kCVPixelBufferPixelFormatTypeKey: @(kCVPixelFormatType_32BGRA),
            (NSString *)kCVPixelBufferWidthKey: @(width),
            (NSString *)kCVPixelBufferHeightKey: @(height),
            (NSString *)kCVPixelBufferCGImageCompatibilityKey: @YES,
            (NSString *)kCVPixelBufferCGBitmapContextCompatibilityKey: @YES
        };

        AVAssetWriterInputPixelBufferAdaptor *adaptor =
            [AVAssetWriterInputPixelBufferAdaptor assetWriterInputPixelBufferAdaptorWithAssetWriterInput:input
                                                                             sourcePixelBufferAttributes:pbAttrs];

        if (![writer canAddInput:input]) {
            fprintf(stderr, "Cannot add AVAssetWriterInput\n");
            return 1;
        }
        [writer addInput:input];

        if (![writer startWriting]) {
            fprintf(stderr, "startWriting failed: %s\n", [[writer.error description] UTF8String]);
            return 1;
        }
        [writer startSessionAtSourceTime:kCMTimeZero];

        CGColorSpaceRef colorSpace = CGColorSpaceCreateDeviceRGB();
        CGBitmapInfo bitmapInfo = kCGBitmapByteOrder32Little | kCGImageAlphaPremultipliedFirst;

        int64_t frameIndex = 0;
        uint8_t header[4];

        while (readExact(header, 4)) {
            uint32_t len = ((uint32_t)header[0] << 24) | ((uint32_t)header[1] << 16) |
                           ((uint32_t)header[2] << 8)  | ((uint32_t)header[3]);
            if (len == 0) break;

            uint8_t *raw = (uint8_t *)malloc(len);
            if (!raw || !readExact(raw, len)) {
                free(raw);
                fprintf(stderr, "Unexpected EOF at frame %lld\n", frameIndex);
                return 1;
            }

            @autoreleasepool {
                NSData *imgData = [NSData dataWithBytesNoCopy:raw length:len freeWhenDone:YES];
                CGImageSourceRef src = CGImageSourceCreateWithData((__bridge CFDataRef)imgData, NULL);
                CGImageRef cgImg = src ? CGImageSourceCreateImageAtIndex(src, 0, NULL) : NULL;
                if (src) CFRelease(src);
                if (!cgImg) {
                    fprintf(stderr, "Failed to decode frame %lld\n", frameIndex);
                    return 1;
                }

                while (!input.readyForMoreMediaData) {
                    usleep(1000);
                }

                CVPixelBufferRef pb = NULL;
                CVReturn cvRet = CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, adaptor.pixelBufferPool, &pb);
                if (cvRet != kCVReturnSuccess || !pb) {
                    CGImageRelease(cgImg);
                    fprintf(stderr, "CVPixelBufferPoolCreatePixelBuffer failed (%d)\n", cvRet);
                    return 1;
                }

                CVPixelBufferLockBaseAddress(pb, 0);
                void *base = CVPixelBufferGetBaseAddress(pb);
                size_t bytesPerRow = CVPixelBufferGetBytesPerRow(pb);
                CGContextRef ctx = CGBitmapContextCreate(base, width, height, 8, bytesPerRow, colorSpace, bitmapInfo);
                if (ctx) {
                    CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
                    CGContextDrawImage(ctx, CGRectMake(0, 0, width, height), cgImg);
                    CGContextRelease(ctx);
                }
                CVPixelBufferUnlockBaseAddress(pb, 0);
                CGImageRelease(cgImg);

                CMTime pts = CMTimeMake(frameIndex, fps);
                BOOL ok = [adaptor appendPixelBuffer:pb withPresentationTime:pts];
                CVPixelBufferRelease(pb);
                if (!ok) {
                    fprintf(stderr, "appendPixelBuffer failed at %lld: %s\n", frameIndex, [[writer.error description] UTF8String]);
                    return 1;
                }
                frameIndex++;
            }
        }

        CGColorSpaceRelease(colorSpace);
        [input markAsFinished];

        dispatch_semaphore_t sem = dispatch_semaphore_create(0);
        [writer finishWritingWithCompletionHandler:^{
            dispatch_semaphore_signal(sem);
        }];
        dispatch_semaphore_wait(sem, DISPATCH_TIME_FOREVER);

        if (writer.status != AVAssetWriterStatusCompleted) {
            fprintf(stderr, "finishWriting failed: %s\n", [[writer.error description] UTF8String]);
            return 1;
        }

        printf("OK frames=%lld path=%s\n", frameIndex, [outputPath UTF8String]);
        return 0;
    }
}
