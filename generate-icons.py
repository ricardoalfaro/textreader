#!/usr/bin/env python3
"""
Script para generar los iconos de la PWA.
Requiere: pip install Pillow
"""

try:
    from PIL import Image, ImageDraw
    import math
except ImportError:
    print("Error: Necesitas instalar Pillow primero:")
    print("pip install Pillow")
    exit(1)

def create_icon(size):
    """Crea un icono de altavoz con ondas de sonido"""
    # Crear imagen con fondo azul
    img = Image.new('RGB', (size, size), color='#2563eb')
    draw = ImageDraw.Draw(img)
    
    center_x, center_y = size // 2, size // 2
    radius = int(size * 0.25)
    line_width = max(2, size // 30)
    
    # Círculo del altavoz
    speaker_x = center_x - size // 8
    draw.ellipse([
        speaker_x - radius, center_y - radius,
        speaker_x + radius, center_y + radius
    ], fill='white')
    
    # Rectángulo del altavoz
    rect_width = int(size * 0.2)
    rect_height = int(size * 0.3)
    draw.rectangle([
        speaker_x - radius - rect_width // 2,
        center_y - rect_height // 2,
        speaker_x - radius + rect_width // 2,
        center_y + rect_height // 2
    ], fill='white')
    
    # Ondas de sonido (arcos)
    wave_start_x = speaker_x + radius + size // 20
    
    for wave_radius in [int(size * 0.15), int(size * 0.25)]:
        points = []
        for angle in range(-45, 46, 2):
            rad = math.radians(angle)
            x = wave_start_x + int(wave_radius * math.cos(rad))
            y = center_y + int(wave_radius * math.sin(rad))
            points.append((x, y))
        
        if len(points) > 1:
            draw.line(points, fill='white', width=line_width)
    
    return img

if __name__ == '__main__':
    print("Generando iconos...")
    
    # Generar icono 192x192
    icon_192 = create_icon(192)
    icon_192.save('icon-192.png', 'PNG')
    print("✓ icon-192.png creado")
    
    # Generar icono 512x512
    icon_512 = create_icon(512)
    icon_512.save('icon-512.png', 'PNG')
    print("✓ icon-512.png creado")
    
    print("\n¡Iconos generados exitosamente!")
