//! One picture in, the text of the first QR code in it out. No dependencies on the page: the caller writes
//! grey pixels into the buffer from `room` and reads the answer back from the same memory.
static mut BUF: Vec<u8> = Vec::new();

/// Space for a grey picture of this size.
#[no_mangle]
pub extern "C" fn room(width: usize, height: usize) -> *mut u8 {
    #[allow(static_mut_refs)]
    unsafe {
        BUF.clear();
        BUF.resize(width.saturating_mul(height).max(1), 0);
        BUF.as_mut_ptr()
    }
}

/// Length of the text now at the start of the buffer, 0 if there is no readable code.
#[no_mangle]
pub extern "C" fn read(width: usize, height: usize) -> usize {
    #[allow(static_mut_refs)]
    unsafe {
        if width < 21 || height < 21 || BUF.len() < width * height { return 0 }
        let text = {
            let mut img = rqrr::PreparedImage::prepare_from_greyscale(width, height, |x, y| BUF[y * width + x]);
            img.detect_grids().iter().find_map(|g| g.decode().ok().map(|(_, text)| text))
        };
        match text {
            Some(t) if t.len() <= BUF.len() => {
                BUF[..t.len()].copy_from_slice(t.as_bytes());
                t.len()
            }
            _ => 0,
        }
    }
}
