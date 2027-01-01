int _fltused = 1;
__asm__(".globl __chkstk\n__chkstk:\n jmp ___chkstk_ms\n");
