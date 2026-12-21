Import("env")

def skip_dsp_fft_asm(node):
    path = node.get_abspath().replace("\\", "/")
    if "/esp-dsp/modules/fft/" in path and path.endswith(".S"):
        return None
    return node

env.AddBuildMiddleware(skip_dsp_fft_asm, "*.S")
