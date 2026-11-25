#ifndef CONFIG_BRANDING_H
#define CONFIG_BRANDING_H
FILE_LICENCE ( GPL2_OR_LATER_OR_UBDL );
#include <config/defaults.h>
#define PRODUCT_NAME ""
#define PRODUCT_SHORT_NAME "Brokkr"
#define PRODUCT_URI "https://ipxe.org"
/* Compiled into the iPXE binary that devices boot; the text keeps its bytes. */
#define PRODUCT_TAG_LINE "Bridge Network Boot"
#define PRODUCT_ERROR_URI "https://ipxe.org/%08x"
#define PRODUCT_COMMAND_URI "https://ipxe.org/cmd/%s"
#define PRODUCT_SETTING_URI "https://ipxe.org/cfg/%s"
#define PRODUCT_SBAT_NAME ""
#define PRODUCT_VENDOR ""
#define PRODUCT_SBAT_GENERATION 0
#include <config/local/branding.h>
#endif /* CONFIG_BRANDING_H */
