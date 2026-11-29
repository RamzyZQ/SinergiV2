import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

export default function ApplicationDetailLoading() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-2" aria-busy="true">
      <div className="space-y-2">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <Card>
        <CardContent className="grid grid-cols-4 gap-3 p-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-2 text-center">
              <Skeleton className="mx-auto size-8 rounded-full" />
              <Skeleton className="mx-auto h-4 w-20" />
            </div>
          ))}
        </CardContent>
      </Card>
      {Array.from({ length: 3 }, (_, index) => (
        <Card key={index}>
          <CardHeader>
            <Skeleton className="h-5 w-48" />
          </CardHeader>
          <CardContent className="space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        </Card>
      ))}
    </div>
  )
}
