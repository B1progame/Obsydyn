//! Looking at the picture of one window, for the button prompt overlay.
//!
//! Windows: Windows.Graphics.Capture, the same screen capture API that OBS and the Xbox Game Bar
//! use. It only asks Windows for the picture of a window; nothing is injected into the game, no
//! hooks, no reading of its memory. A large picture is shrunk on the graphics card (mip levels) so
//! the processor only sees about 1920 pixels across.
//! Elsewhere: not available yet (Wayland needs the screencast portal with a consent dialog).

use crate::promptdet::Rgb;

#[cfg(not(windows))]
pub struct Grabber;

#[cfg(not(windows))]
impl Grabber {
    pub fn new(_hwnd: isize) -> Result<Grabber, String> { Err("Not available on this system yet".into()) }
    pub fn grab(&mut self) -> Result<Option<Rgb>, String> { Ok(None) }
}

#[cfg(windows)]
pub use win::Grabber;

#[cfg(windows)]
mod win {
    use super::Rgb;
    use windows::core::Interface;
    use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession};
    use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
    use windows::Graphics::DirectX::DirectXPixelFormat;
    use windows::Graphics::SizeInt32;
    use windows::Win32::Foundation::{HMODULE, HWND};
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
    use windows::Win32::Graphics::Direct3D11::*;
    use windows::Win32::Graphics::Dxgi::Common::DXGI_FORMAT_B8G8R8A8_UNORM;
    use windows::Win32::Graphics::Dxgi::IDXGIDevice;
    use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
    use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;

    const MAX_W: u32 = 1920;

    pub struct Grabber {
        dev: ID3D11Device,
        ctx: ID3D11DeviceContext,
        pool: Direct3D11CaptureFramePool,
        session: GraphicsCaptureSession,
        d3d: IDirect3DDevice,
        size: SizeInt32,
        /// (source size, mip texture, staging texture, level)
        cache: Option<((u32, u32), Option<ID3D11Texture2D>, ID3D11Texture2D, u32)>,
    }

    impl Drop for Grabber { fn drop(&mut self) { let _ = self.session.Close(); let _ = self.pool.Close(); } }

    fn e(x: windows::core::Error) -> String { x.message().to_string() }

    impl Grabber {
        pub fn new(hwnd: isize) -> Result<Grabber, String> {
            if !GraphicsCaptureSession::IsSupported().map_err(e)? { return Err("Windows screen capture is not supported here".into()) }
            unsafe {
                let mut dev: Option<ID3D11Device> = None;
                let mut ctx: Option<ID3D11DeviceContext> = None;
                D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut dev), None, Some(&mut ctx)).map_err(e)?;
                let (dev, ctx) = (dev.ok_or("no graphics device")?, ctx.ok_or("no graphics context")?);
                let dxgi: IDXGIDevice = dev.cast().map_err(e)?;
                let d3d: IDirect3DDevice = CreateDirect3D11DeviceFromDXGIDevice(&dxgi).map_err(e)?.cast().map_err(e)?;
                let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>().map_err(e)?;
                let item: GraphicsCaptureItem = interop.CreateForWindow(HWND(hwnd as *mut _)).map_err(e)?;
                let size = item.Size().map_err(e)?;
                let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&d3d, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size).map_err(e)?;
                let session = pool.CreateCaptureSession(&item).map_err(e)?;
                // no cursor in the picture; the yellow border is switched off where Windows allows it
                let _ = session.SetIsCursorCaptureEnabled(false);
                let _ = session.SetIsBorderRequired(false);
                session.StartCapture().map_err(e)?;
                Ok(Grabber { dev, ctx, pool, session, d3d, size, cache: None })
            }
        }

        /// The newest picture since the last call, shrunk to at most 1920 across; None when the window has not changed.
        pub fn grab(&mut self) -> Result<Option<Rgb>, String> {
            let mut last = None;
            while let Ok(f) = self.pool.TryGetNextFrame() { last = Some(f) }
            let Some(frame) = last else { return Ok(None) };
            let cs = frame.ContentSize().map_err(e)?;
            if cs.Width != self.size.Width || cs.Height != self.size.Height {
                // the window was resized: new buffers from the next picture on
                self.size = cs;
                let _ = self.pool.Recreate(&self.d3d, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, cs);
                self.cache = None;
                return Ok(None);
            }
            unsafe {
                let access: IDirect3DDxgiInterfaceAccess = frame.Surface().map_err(e)?.cast().map_err(e)?;
                let tex: ID3D11Texture2D = access.GetInterface().map_err(e)?;
                let mut desc = D3D11_TEXTURE2D_DESC::default();
                tex.GetDesc(&mut desc);
                let key = (desc.Width, desc.Height);
                if self.cache.as_ref().map(|c| c.0) != Some(key) {
                    let mut level = 0u32;
                    while (desc.Width >> level) > MAX_W { level += 1 }
                    let mip = if level > 0 {
                        let mut d = desc;
                        d.MipLevels = 0; d.ArraySize = 1; d.Usage = D3D11_USAGE_DEFAULT; d.CPUAccessFlags = 0;
                        d.BindFlags = (D3D11_BIND_SHADER_RESOURCE.0 | D3D11_BIND_RENDER_TARGET.0) as u32;
                        d.MiscFlags = D3D11_RESOURCE_MISC_GENERATE_MIPS.0 as u32;
                        d.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
                        let mut t = None;
                        self.dev.CreateTexture2D(&d, None, Some(&mut t)).map_err(e)?;
                        t
                    } else { None };
                    let mut s = D3D11_TEXTURE2D_DESC { Width: (desc.Width >> level).max(1), Height: (desc.Height >> level).max(1), MipLevels: 1, ArraySize: 1, Format: DXGI_FORMAT_B8G8R8A8_UNORM, Usage: D3D11_USAGE_STAGING, ..Default::default() };
                    s.SampleDesc.Count = 1;
                    s.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
                    let mut st = None;
                    self.dev.CreateTexture2D(&s, None, Some(&mut st)).map_err(e)?;
                    self.cache = Some((key, mip, st.ok_or("no staging texture")?, level));
                }
                let (_, mip, staging, level) = self.cache.as_ref().unwrap();
                let (w, h);
                match mip {
                    Some(m) => {
                        self.ctx.CopySubresourceRegion(m, 0, 0, 0, 0, &tex, 0, None);
                        let mut srv = None;
                        self.dev.CreateShaderResourceView(m, None, Some(&mut srv)).map_err(e)?;
                        self.ctx.GenerateMips(&srv.ok_or("no view")?);
                        self.ctx.CopySubresourceRegion(staging, 0, 0, 0, 0, m, *level, None);
                        w = (desc.Width >> level).max(1) as usize; h = (desc.Height >> level).max(1) as usize;
                    }
                    None => { self.ctx.CopyResource(staging, &tex); w = desc.Width as usize; h = desc.Height as usize; }
                }
                let mut m = D3D11_MAPPED_SUBRESOURCE::default();
                self.ctx.Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut m)).map_err(e)?;
                let mut px = vec![0u8; w * h * 3];
                for y in 0..h {
                    let row = std::slice::from_raw_parts((m.pData as *const u8).add(y * m.RowPitch as usize), w * 4);
                    for x in 0..w { let o = (y * w + x) * 3; px[o] = row[x * 4 + 2]; px[o + 1] = row[x * 4 + 1]; px[o + 2] = row[x * 4] }
                }
                self.ctx.Unmap(staging, 0);
                Ok(Some(Rgb { w, h, px }))
            }
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    /// Manual check: captures the biggest visible top-level window and times it. Run with --ignored.
    #[test]
    #[ignore]
    fn capture_a_real_window() {
        use windows_sys::Win32::UI::WindowsAndMessaging::*;
        unsafe extern "system" fn each(h: *mut core::ffi::c_void, l: isize) -> i32 {
            let best = &mut *(l as *mut (isize, i32));
            let mut r = std::mem::zeroed();
            if IsWindowVisible(h) != 0 && IsIconic(h) == 0 && GetWindowRect(h, &mut r) != 0 {
                let a = (r.right - r.left) * (r.bottom - r.top);
                let mut t = [0u16; 8];
                if a > best.1 && GetWindowTextW(h, t.as_mut_ptr(), 8) > 0 { *best = (h as isize, a) }
            }
            1
        }
        let mut best = (0isize, 0i32);
        unsafe { EnumWindows(Some(each), &mut best as *mut _ as isize) };
        let mut g = super::Grabber::new(best.0).expect("grabber");
        let mut img = None;
        for _ in 0..30 { std::thread::sleep(std::time::Duration::from_millis(100)); if let Some(i) = g.grab().expect("grab") { img = Some(i); break } }
        let img = img.expect("no frame");
        eprintln!("captured {}x{}", img.w, img.h);
        let t = std::time::Instant::now();
        let n = crate::promptdet::detect(&img).len();
        eprintln!("detect {:?} found {n}", t.elapsed());
        assert!(img.px.iter().any(|&b| b > 10), "all black");
    }
}
