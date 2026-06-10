# Lab 3 — Observabilidad y Monitoreo en Kubernetes
## Guía de Ejecución para Windows (PowerShell)

---

## PASO 1: Preparación del Clúster
> **Enunciado:** *"Iniciar Minikube con suficientes recursos y habilitar el addon de métricas"*
> Este paso cumple directamente con el **Paso 1** del laboratorio. Sin el addon `metrics-server` activo, el comando `kubectl top pods` no funcionará y no podrás comparar los datos de la terminal con los de Grafana como recomienda el enunciado.

```powershell
minikube start --cpus 4 --memory 8192
```

```powershell
minikube addons enable metrics-server
```

```powershell
kubectl create namespace monitoring
```

---

## PASO 2: Despliegue del Stack de Monitoreo (Prometheus + Grafana)
> **Enunciado:** *"Instalar el kube-prometheus-stack (que incluye Prometheus, Grafana y Alertmanager)"*
> Este paso corresponde al **Paso 2** del laboratorio. Las flags `serviceMonitorSelectorNilUsesHelmValues=false` son críticas: le indican a Prometheus que descubra **todos** los ServiceMonitors del clúster, no solo los del Helm release. Sin esto, Prometheus ignorará los ServiceMonitors de tus microservicios.

```powershell
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
```

```powershell
helm repo update
```

```powershell
helm install monitoring prometheus-community/kube-prometheus-stack `
  --namespace monitoring `
  --set prometheus.prometheusSpec.podMonitorSelectorNilUsesHelmValues=false `
  --set prometheus.prometheusSpec.serviceMonitorSelectorNilUsesHelmValues=false
```

Esperar a que todos los pods del namespace `monitoring` estén en estado `Running` antes de continuar:

```powershell
kubectl get pods -n monitoring -w
```

Presiona `Ctrl+C` cuando todos los pods aparezcan como `Running` o `Completed`.

---

## PASO 3: Construir las Imágenes Docker dentro de Minikube
> **Enunciado:** *"Desplegar en el clúster al menos dos de los microservicios del proyecto"*
> En Minikube el daemon de Docker es interno. Si construyes las imágenes en el Docker de Windows, Minikube no las encontrará. Este bloque apunta tu sesión de PowerShell al Docker de Minikube para que las imágenes queden disponibles directamente en el clúster. Esto es equivalente al `eval $(minikube docker-env)` de Linux.

```powershell
# Configurar el entorno Docker para apuntar al daemon de Minikube
& minikube -p minikube docker-env --shell powershell | Invoke-Expression
```

Ahora construir cada imagen (ejecutar desde la raíz del proyecto donde están las carpetas de cada servicio):

```powershell
docker build -t orders-service:latest ./orders-service
```

```powershell
docker build -t skills-service:latest ./skills-service
```

```powershell
docker build -t users-service:latest ./users-service
```

---

## PASO 4: Instrumentación — Desplegar los Microservicios con sus Manifiestos
> **Enunciado:** *"Desplegar los microservicios, exponer el endpoint /metrics y configurar un ServiceMonitor para que Prometheus descubra y lea las métricas automáticamente"*
> Este paso cubre el **Paso 3** completo del laboratorio. Se aplican tres tipos de manifiestos por servicio: el **Deployment** (define los pods y réplicas), el **Service** (expone el puerto con nombre `http`, requerido por el ServiceMonitor), y el **ServiceMonitor** (le indica a Prometheus cómo y cada cuánto scrappear el endpoint `/metrics`). Esto implementa el concepto de **Service Discovery** explicado en el documento de investigación.

```powershell
kubectl apply -f k8s-monitoring/
```
---

## PASO 5: Verificar que Todo Esté Correcto
> **Enunciado:** *"Asegurarse de que los servicios sean accesibles"* y criterio de **Configuración de Infraestructura (25 pts)**
> Antes de acceder a Grafana es fundamental verificar que Prometheus haya descubierto los servicios. Si los targets no aparecen en Prometheus, el ServiceMonitor no está funcionando y las gráficas de Grafana estarán vacías.

```powershell
# Ver los pods de los microservicios (deben estar Running)
kubectl get pods
```

```powershell
# Ver los pods del stack de monitoreo (deben estar Running)
kubectl get pods -n monitoring
```

```powershell
# Verificar que los ServiceMonitors fueron creados correctamente
kubectl get servicemonitors -n monitoring
```

```powershell
# Acceder a la UI de Prometheus para confirmar que detectó los targets
kubectl port-forward -n monitoring svc/monitoring-kube-prometheus-prometheus 9090:9090
```

Abrir en el navegador: `http://localhost:9090/targets`

Busca las entradas `orders-service`, `skills-service` y `users-service` con estado **UP**. Presiona `Ctrl+C` en PowerShell cuando termines de verificar.

---

## PASO 6: Acceder a Grafana
> **Enunciado:** *"Acceder a Grafana e importar o crear un Dashboard"* — **Paso 4** del laboratorio y criterio de **Dashboard de Grafana (20 pts)**
> Grafana es la herramienta de visualización. Necesita estar accesible para crear los paneles del dashboard requeridos: disponibilidad de réplicas, latencia de transacciones, y consumo de CPU/Memoria.

```powershell
kubectl port-forward -n monitoring svc/monitoring-grafana 3000:80
```

Abrir en el navegador: `http://localhost:3000`

- **Usuario:** `admin`
- **Contraseña(Ejecutar el siguiente comando):** 
```
kubectl get secret monitoring-grafana `
-n monitoring `
-o jsonpath="{.data.admin-password}" |
% { [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($_)) }
```

Presiona `Ctrl+C` cuando termines de trabajar en Grafana.

> **Tip para el video:** Puedes mantener este comando corriendo en una terminal y abrir otra para los siguientes pasos.

---

## PASO 7: Generar Tráfico para Poblar las Métricas
> **Enunciado:** *"Realizar una prueba de estrés o eliminar un Pod para mostrar cómo Grafana refleja el cambio de estado"* — criterio de **Prueba de Estrés / Fallo (15 pts)**
> Sin tráfico, las gráficas de Grafana estarán planas. Este paso genera requests HTTP reales contra el servicio para que el histograma de latencia (`orders_http_request_duration_seconds`) acumule datos visibles en el dashboard.

Abrir una **nueva ventana de PowerShell** y ejecutar:

```powershell
# Hacer port-forward del servicio en segundo plano
kubectl port-forward svc/orders-service 3003:3003
```

En **otra ventana de PowerShell**, ejecutar el loop de requests:

```powershell
# Generar 200 requests al servicio de orders
1..200 | ForEach-Object {
    Invoke-WebRequest -Uri "http://localhost:3003/" -UseBasicParsing | Out-Null
    Start-Sleep -Milliseconds 100
}
```

---

## PASO 8: Prueba de Estrés / Fallo de Pod
> **Enunciado:** *"Eliminar un Pod para mostrar cómo Grafana refleja el cambio de estado"* y *"prueba de estrés"* — criterio **Prueba de Estrés / Fallo (15 pts)**
> Esta es la evidencia más importante del video. Al eliminar un pod, Kubernetes lo recrea automáticamente (resilencia). Grafana debe mostrar cómo la métrica de réplicas disponibles cae momentáneamente y luego se recupera. Al escalar a 0, el servicio queda completamente caído — visible en el dashboard como 0 réplicas activas.

```powershell
# Ver el nombre exacto de los pods actuales
kubectl get pods
```

```powershell
# Eliminar uno de los pods de orders-service (reemplazar <nombre-del-pod> con el nombre real)
kubectl delete pod <nombre-del-pod-orders>
```

```powershell
# Observar en tiempo real cómo Kubernetes recrea el pod automáticamente
kubectl get pods -w
```

```powershell
# Comparar lo que muestra la terminal con lo que muestra Grafana (como recomienda el enunciado)
kubectl top pods
```

### Para simular caída total del servicio:

```powershell
# Escalar a 0 réplicas (el servicio deja de responder)
kubectl scale deployment orders-service --replicas=0
```

```powershell
# Verificar que no hay pods corriendo
kubectl get pods
```

```powershell
# Restaurar el servicio
kubectl scale deployment orders-service --replicas=3
```

---

## PASO 9: Consultas PromQL para el Dashboard de Grafana
> **Enunciado:** *"Crear un Dashboard que visualice: Disponibilidad, Rendimiento y Carga"* — criterio **Dashboard de Grafana (20 pts)**
> Estas son las queries exactas para los tres paneles requeridos por el enunciado. Cada una mapea directamente a un criterio de evaluación del dashboard.

En Grafana → **Dashboards → New Dashboard → Add Visualization** → seleccionar datasource **Prometheus**.

**Panel 1 — Disponibilidad: réplicas vivas**
```
kube_deployment_status_replicas_available{deployment="orders-service"}
```

**Panel 2 — Rendimiento: latencia p95 de transacciones**
```
histogram_quantile(0.95, rate(orders_http_request_duration_seconds_bucket[5m]))
```

**Panel 3 — Carga: consumo de CPU del pod**
```
rate(container_cpu_usage_seconds_total{pod=~"orders-service.*", container="orders-service"}[5m])
```

**Panel 4 — Carga: consumo de Memoria del pod**
```
container_memory_usage_bytes{pod=~"orders-service.*", container="orders-service"}
```

**Panel 5 — Rate de requests (métrica de negocio)**
```
rate(orders_http_request_duration_seconds_count[1m])
```

---

## Referencia Rápida — Comandos de Diagnóstico

```powershell
# Ver logs de un pod si algo falla
kubectl logs <nombre-del-pod>

# Describir un pod para ver eventos de error
kubectl describe pod <nombre-del-pod>

# Ver si los ServiceMonitors están en el namespace correcto
kubectl get servicemonitors --all-namespaces

# Verificar que el endpoint /metrics responde correctamente
kubectl port-forward svc/orders-service 3003:3003
# Luego en el navegador: http://localhost:3003/metrics
```