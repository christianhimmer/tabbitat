#!/usr/bin/env bash
#
# Crea la instancia A1.Flex de Tabbitat reintentando hasta que haya hueco.
# Pensado para pegar en Oracle Cloud Shell (ya autenticado).
#
#   bash crear-a1.sh
#
# Prueba primero 2 OCPU / 8 GB y luego 1 OCPU / 6 GB, cada 45 s, hasta que
# Oracle tenga capacidad. Cuando entra, imprime la IP pública y termina.

set -u

PUB="ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDQEBNkGOaKy22kTkurCiFpnwHzO0mMynhAEeW1AcT8/eLC+mhptZKqDS73x5a52Hk+5iFMKDOvJM7WzTSQUVN7l1yYqP3SNP6Y31dOVI3hh/7r0n6LfHMQbvxDlNjhguJNAhwEd/msVUh9jzIxMr1GwxlqtCPPmzyJvKT8ZMVdga8XtPZ2up1R2Hios4ZKiRb/CUN5PUWuUt/Z6Fp4BbSLKVPAvvdUvaUi6n3P2MUkrvwR8xfW6HSwIkUhOxSTEjuHKlx+AsWdcHK8NaUvq029Q6JJN7HGh73/DJcAm6Kgk/dFQKzpUF3XiVWfqBAC246P5dKa4CAUCAmMQ8LW1iYp"

NOMBRE="tabbitat-a1"
SUBNET_NOMBRE="public subnet-mailflow-vcn"

echo "→ leyendo la configuración de Cloud Shell"
T=$(awk -F= '/^tenancy=/{print $2}' "$HOME/.oci/config" | tr -d ' ')
[ -n "$T" ] || { echo "✗ no encuentro la tenencia en ~/.oci/config"; exit 1; }

AD=$(oci iam availability-domain list --compartment-id "$T" --query 'data[0].name' --raw-output)
SUB=$(oci network subnet list --compartment-id "$T" --all \
      --query "data[?\"display-name\"=='$SUBNET_NOMBRE'].id | [0]" --raw-output)
IMG=$(oci compute image list --compartment-id "$T" --all \
      --operating-system "Canonical Ubuntu" \
      --query "data[?contains(\"display-name\",'aarch64')] | sort_by(@, &\"time-created\") | [-1].id" \
      --raw-output)

echo "   dominio:   $AD"
echo "   subred:    ${SUB:0:40}…"
echo "   imagen:    ${IMG:0:40}…"

[ "$SUB" != "null" ] || { echo "✗ no encuentro la subred '$SUBNET_NOMBRE'"; exit 1; }
[ "$IMG" != "null" ] || { echo "✗ no encuentro imagen de Ubuntu para ARM"; exit 1; }

intento=0
while true; do
  intento=$((intento + 1))

  for CFG in '{"ocpus":2,"memoryInGBs":8}' '{"ocpus":1,"memoryInGBs":6}'; do
    OCPUS=$(echo "$CFG" | sed 's/[^0-9,]/ /g' | cut -d, -f1 | tr -d ' ')
    GB=$(echo "$CFG" | sed 's/[^0-9,]/ /g' | cut -d, -f2 | tr -d ' ')

    printf '%s  intento %s · %s OCPU / %s GB … ' "$(date +%H:%M:%S)" "$intento" "$OCPUS" "$GB"

    SALIDA=$(oci compute instance launch \
      --availability-domain "$AD" \
      --compartment-id "$T" \
      --shape "VM.Standard.A1.Flex" \
      --shape-config "$CFG" \
      --image-id "$IMG" \
      --subnet-id "$SUB" \
      --assign-public-ip true \
      --display-name "$NOMBRE" \
      --metadata "{\"ssh_authorized_keys\":\"$PUB\"}" \
      --query 'data.id' --raw-output 2>&1)

    if echo "$SALIDA" | grep -q '^ocid1.instance'; then
      echo "¡dentro!"
      echo
      echo "→ esperando a que arranque"
      sleep 25

      VNIC=$(oci compute instance list-vnics --instance-id "$SALIDA" --query 'data[0].id' --raw-output)
      IP=$(oci network vnic get --vnic-id "$VNIC" --query 'data."public-ip"' --raw-output)

      echo
      echo "=================================================="
      echo "  INSTANCIA CREADA"
      echo "  id: $SALIDA"
      echo "  IP: $IP"
      echo "=================================================="
      exit 0
    fi

    if echo "$SALIDA" | grep -qi 'out of capacity'; then
      echo "sin hueco"
    else
      echo "error"
      echo "   $SALIDA"
    fi
  done

  echo "   … reintentando en 45 s (Ctrl+C para parar)"
  sleep 45
done
