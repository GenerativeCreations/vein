#define WIN32_LEAN_AND_MEAN
#define SystemTimeToTzSpecificLocalTimeEx hidden_
#include <windows.h>
#undef SystemTimeToTzSpecificLocalTimeEx
/* Test build only: Wine 9 lacks this function; its older twin gives the same answer. */
BOOL WINAPI SystemTimeToTzSpecificLocalTimeEx(const void*d,const SYSTEMTIME*u,SYSTEMTIME*l){(void)d;return SystemTimeToTzSpecificLocalTime(0,(SYSTEMTIME*)u,l);}
void *__imp_SystemTimeToTzSpecificLocalTimeEx=(void*)SystemTimeToTzSpecificLocalTimeEx;
