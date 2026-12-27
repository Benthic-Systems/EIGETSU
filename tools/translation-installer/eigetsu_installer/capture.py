"""Development-only capture of the specified Tk window, never the desktop."""
import ctypes
from ctypes import wintypes
import os


def capture_window(root, path):
    if os.name != "nt":
        raise RuntimeError("Window capture requires Windows.")
    from PIL import Image
    user = ctypes.WinDLL("user32", use_last_error=True)
    gdi = ctypes.WinDLL("gdi32", use_last_error=True)
    handle = ctypes.c_void_p
    user.GetAncestor.argtypes = (handle, wintypes.UINT)
    user.GetAncestor.restype = handle
    user.GetWindowRect.argtypes = (handle, ctypes.POINTER(wintypes.RECT))
    user.GetWindowDC.argtypes = (handle,)
    user.GetWindowDC.restype = handle
    user.ReleaseDC.argtypes = (handle, handle)
    user.PrintWindow.argtypes = (handle, handle, wintypes.UINT)
    gdi.CreateCompatibleDC.argtypes = (handle,)
    gdi.CreateCompatibleDC.restype = handle
    gdi.CreateCompatibleBitmap.argtypes = (handle, ctypes.c_int, ctypes.c_int)
    gdi.CreateCompatibleBitmap.restype = handle
    gdi.SelectObject.argtypes = (handle, handle)
    gdi.SelectObject.restype = handle
    gdi.DeleteObject.argtypes = (handle,)
    gdi.DeleteDC.argtypes = (handle,)
    gdi.GetDIBits.argtypes = (handle, handle, wintypes.UINT, wintypes.UINT, handle, handle, wintypes.UINT)
    class Header(ctypes.Structure):
        _fields_ = [("size", wintypes.DWORD), ("width", wintypes.LONG), ("height", wintypes.LONG),
                    ("planes", wintypes.WORD), ("bits", wintypes.WORD), ("compression", wintypes.DWORD),
                    ("image_size", wintypes.DWORD), ("xppm", wintypes.LONG), ("yppm", wintypes.LONG),
                    ("used", wintypes.DWORD), ("important", wintypes.DWORD)]
    root.update_idletasks()
    hwnd = user.GetAncestor(root.winfo_id(), 2)
    rect = wintypes.RECT()
    if not hwnd or not user.GetWindowRect(hwnd, ctypes.byref(rect)):
        raise RuntimeError("Cannot identify the preview window.")
    width, height = rect.right - rect.left, rect.bottom - rect.top
    if width <= 0 or height <= 0:
        raise RuntimeError("Preview window has no size.")
    dc = user.GetWindowDC(hwnd)
    mem = bitmap = old = None
    try:
        if not dc:
            raise RuntimeError("Cannot capture preview window.")
        mem = gdi.CreateCompatibleDC(dc)
        bitmap = gdi.CreateCompatibleBitmap(dc, width, height)
        if not mem or not bitmap:
            raise RuntimeError("Cannot allocate capture buffer.")
        old = gdi.SelectObject(mem, bitmap)
        if not user.PrintWindow(hwnd, mem, 2):
            raise RuntimeError("Window capture failed.")
        gdi.SelectObject(mem, old)
        old = None
        header = Header(ctypes.sizeof(Header), width, -height, 1, 32, 0, width*height*4, 0, 0, 0, 0)
        pixels = ctypes.create_string_buffer(width*height*4)
        if not gdi.GetDIBits(mem, bitmap, 0, height, pixels, ctypes.byref(header), 0):
            raise RuntimeError("Cannot read preview capture.")
        image = Image.frombytes("RGB", (width, height), pixels.raw, "raw", "BGRX")
        with open(path, "xb") as f:
            image.save(f, "PNG")
    finally:
        if old and mem:
            gdi.SelectObject(mem, old)
        if bitmap:
            gdi.DeleteObject(bitmap)
        if mem:
            gdi.DeleteDC(mem)
        if dc:
            user.ReleaseDC(hwnd, dc)
