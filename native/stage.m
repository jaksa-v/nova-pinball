// The Metal half of the picture: holds the renders on the graphics chip and draws a frame from them.
#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <math.h>

static const char SHADER[] = {
#embed "table.metal"
    , 0};

enum { SLOTS = 7, TARGETS = 4 };

@interface NovaStage : NSObject {
@public
    id<MTLDevice> device;
    id<MTLCommandQueue> queue;
    id<MTLRenderPipelineState> pipeline;
    id<MTLComputePipelineState> near_pipeline;
    id<MTLBuffer> near;
    id<MTLTexture> layers;
    id<MTLBuffer> data[SLOTS];                // slot 0 is kept in layers instead
    id<MTLTexture> target[TARGETS];
    NSUInteger next;
    double gpu_seconds;
}
@end
@implementation NovaStage
@end

// Packs three half floats into 32 bits: nine bits each and a shared exponent.
static uint32_t rgb9e5(const __fp16 *b, NSUInteger w) {
    float c[3] = {fmaxf(b[0], 0), fmaxf(b[w], 0), fmaxf(b[2 * w], 0)}, top = fmaxf(c[0], fmaxf(c[1], c[2]));
    int e;
    frexpf(top, &e);
    if (e < -15) e = -15;
    if (roundf(ldexpf(top, 9 - e)) > 511) e++;
    uint32_t out = (uint32_t)(e + 15) << 27;
    for (int i = 0; i < 3; i++) out |= (uint32_t)fminf(roundf(ldexpf(c[i], 9 - e)), 511) << (9 * i);
    return out;
}

// The light layers are read in full every frame, so they get the most compact form.
static id<MTLTexture> layer_texture(NovaStage *s, const uint8_t *bytes, size_t len) {
    NSUInteger w = s->target[0].width, h = s->target[0].height, n = len / (w * h * 6);
    if (!n || len != n * w * h * 6) return nil;
    MTLTextureDescriptor *td = [MTLTextureDescriptor new];
    td.textureType = MTLTextureType2DArray;
    td.pixelFormat = MTLPixelFormatRGB9E5Float;
    td.width = w;
    td.height = h;
    td.arrayLength = n;
    td.usage = MTLTextureUsageShaderRead;
    td.storageMode = MTLStorageModeShared;
    id<MTLTexture> t = [s->device newTextureWithDescriptor:td];
    uint32_t *px = malloc(w * h * 4);
    if (!t || !px) { free(px); return nil; }
    for (NSUInteger g = 0; g < n; g++) {
        const __fp16 *src = (const __fp16 *)bytes + g * w * h * 3;
        dispatch_apply(h, DISPATCH_APPLY_AUTO, ^(size_t y) { for (NSUInteger x = 0; x < w; x++) px[y * w + x] = rgb9e5(src + y * w * 3 + x, w); });
        [t replaceRegion:MTLRegionMake2D(0, 0, w, h) mipmapLevel:0 slice:g withBytes:px bytesPerRow:w * 4 bytesPerImage:w * h * 4];
    }
    free(px);
    return t;
}

static NovaStage *stage_of(uint64_t h) { return (__bridge NovaStage *)(void *)(uintptr_t)h; }

/// Returns a stage that draws w by h pictures, or 0 if the graphics chip is unavailable.
uint64_t nova_stage_open(uint64_t w, uint64_t h) {
    @autoreleasepool {
        NovaStage *s = [NovaStage new];
        s->device = MTLCreateSystemDefaultDevice();
        if (!s->device) return 0;
        NSError *err = nil;
        id<MTLLibrary> lib = [s->device newLibraryWithSource:@(SHADER) options:nil error:&err];
        if (!lib) { NSLog(@"table.metal: %@", err.localizedDescription); return 0; }
        MTLRenderPipelineDescriptor *pd = [MTLRenderPipelineDescriptor new];
        pd.vertexFunction = [lib newFunctionWithName:@"table_corner"];
        pd.fragmentFunction = [lib newFunctionWithName:@"table_pixel"];
        pd.colorAttachments[0].pixelFormat = MTLPixelFormatRGBA8Unorm_sRGB;
        s->pipeline = [s->device newRenderPipelineStateWithDescriptor:pd error:&err];
        if (!s->pipeline) { NSLog(@"table.metal: %@", err.localizedDescription); return 0; }
        s->near_pipeline = [s->device newComputePipelineStateWithFunction:[lib newFunctionWithName:@"table_near"] error:&err];
        if (!s->near_pipeline) { NSLog(@"table.metal: %@", err.localizedDescription); return 0; }
        s->queue = [s->device newCommandQueue];
        MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm_sRGB width:w height:h mipmapped:NO];
        td.usage = MTLTextureUsageShaderRead | MTLTextureUsageRenderTarget;
        td.storageMode = MTLStorageModeShared;
        for (int i = 0; i < TARGETS; i++) if (!(s->target[i] = [s->device newTextureWithDescriptor:td])) return 0;
        return (uint64_t)(uintptr_t)CFBridgingRetain(s);
    }
}

/// Copies one block of render data to the graphics chip.
uint64_t nova_stage_load(uint64_t stage, uint64_t slot, const uint8_t *bytes, size_t len) {
    NovaStage *s = stage_of(stage);
    if (!s || slot >= SLOTS || !len) return 0;
    if (slot == 0) return (s->layers = layer_texture(s, bytes, len)) != nil;
    s->data[slot] = [s->device newBufferWithBytes:bytes length:len options:MTLResourceStorageModeShared];
    return s->data[slot] != nil;
}

/// Draws the frame described by `count` floats and returns its texture, finished and ready to show, or 0.
uint64_t nova_stage_draw(uint64_t stage, const float *frame, size_t count) {
    NovaStage *s = stage_of(stage);
    size_t len = count * sizeof(float);
    if (!s || !len || len > 4096) return 0;
    if (!s->layers) return 0;
    for (int i = 1; i < SLOTS; i++) if (!s->data[i]) return 0;
    @autoreleasepool {
        s->next = (s->next + 1) % TARGETS;
        MTLRenderPassDescriptor *rp = [MTLRenderPassDescriptor renderPassDescriptor];
        rp.colorAttachments[0].texture = s->target[s->next];
        rp.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        rp.colorAttachments[0].storeAction = MTLStoreActionStore;
        id<MTLCommandBuffer> cb = [s->queue commandBuffer];
        if (!s->near) {
            NSUInteger w = s->target[0].width, h = s->target[0].height;
            s->near = [s->device newBufferWithLength:w * h * 8 options:MTLResourceStorageModePrivate];
            id<MTLComputeCommandEncoder> c = [cb computeCommandEncoder];
            [c setComputePipelineState:s->near_pipeline];
            [c setBytes:frame length:len atIndex:0];
            [c setBuffer:s->data[1] offset:0 atIndex:2];
            [c setBuffer:s->near offset:0 atIndex:8];
            [c dispatchThreads:MTLSizeMake(w, h, 1) threadsPerThreadgroup:MTLSizeMake(16, 16, 1)];
            [c endEncoding];
        }
        id<MTLRenderCommandEncoder> e = [cb renderCommandEncoderWithDescriptor:rp];
        [e setRenderPipelineState:s->pipeline];
        [e setFragmentBytes:frame length:len atIndex:0];
        [e setFragmentTexture:s->layers atIndex:0];
        for (int i = 1; i < SLOTS; i++) [e setFragmentBuffer:s->data[i] offset:0 atIndex:i + 1];
        [e setFragmentBuffer:s->near offset:0 atIndex:SLOTS + 1];
        [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [e endEncoding];
        [cb commit];
        [cb waitUntilCompleted];
        if (cb.status != MTLCommandBufferStatusCompleted) { NSLog(@"table.metal: %@", cb.error.localizedDescription); return 0; }
        s->gpu_seconds = cb.GPUEndTime - cb.GPUStartTime;
        return (uint64_t)(uintptr_t)(__bridge void *)s->target[s->next];
    }
}

/// Copies the latest frame's RGBA pixels out.
uint64_t nova_stage_read(uint64_t stage, uint8_t *out, size_t len) {
    NovaStage *s = stage_of(stage);
    if (!s) return 0;
    id<MTLTexture> t = s->target[s->next];
    if (len != t.width * t.height * 4) return 0;
    [t getBytes:out bytesPerRow:t.width * 4 fromRegion:MTLRegionMake2D(0, 0, t.width, t.height) mipmapLevel:0];
    return 1;
}

/// How long the graphics chip spent on the latest frame, in microseconds.
uint64_t nova_stage_gpu_us(uint64_t stage) { NovaStage *s = stage_of(stage); return s ? (uint64_t)(s->gpu_seconds * 1e6) : 0; }

void nova_stage_close(uint64_t stage) { if (stage) CFBridgingRelease((void *)(uintptr_t)stage); }

/// Shows a message and waits for OK.
void nova_alert(const uint8_t *text, size_t len) {
    @autoreleasepool {
        NSString *s = [[NSString alloc] initWithBytes:text length:len encoding:NSUTF8StringEncoding];
        CFUserNotificationDisplayAlert(0, kCFUserNotificationStopAlertLevel, NULL, NULL, NULL, CFSTR("Nova Pinball could not start"), (__bridge CFStringRef)(s ?: @""), CFSTR("OK"), NULL, NULL, NULL);
    }
}
